import { NextRequest, NextResponse, after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getGymForUser } from '@/lib/supabase/queries'
import { checkRateLimit, ROUTE_LIMITS } from '@/lib/rateLimit'
import { apiLogger } from '@/lib/logger'
import { reportAlertInBackground } from '@/lib/monitoring/alert'
import type { AlertInput } from '@/lib/monitoring/alert'
import { gymIsWritable } from '@/lib/subscription-utils'
import { normalizeRequestPath } from '@/lib/activity/normalize'
import type { SupabaseClient } from '@supabase/supabase-js'

export type AuthContext = {
  user: { id: string; email?: string }
  gym: { id: string; name: string } & GymWriteFields
  supabase: SupabaseClient
  log: ReturnType<typeof apiLogger>
}

/** Subscription columns loaded by getGymForUser; optional so tests and callers can pass a bare gym. */
type GymWriteFields = {
  is_active?: boolean | null
  subscription_status?: string | null
  plan_type?: string | null
  trial_ends_at?: string | null
  subscription_ends_at?: string | null
}

type HandlerFn = (
  req: NextRequest,
  ctx: AuthContext
) => Promise<NextResponse>

/**
 * Methods that are "safe" per RFC 9110 — they must not produce side effects, so
 * CSRF protection is unnecessary (and requiring a custom header on GET would
 * break <img>, <link>, and other browser-initiated reads).
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Returns true if the request origin matches the deployment.
 *
 * Browsers ALWAYS set the `Origin` header on state-changing same-site requests
 * and on cross-origin requests. A cross-site form or fetch from an attacker's
 * domain will carry the attacker's origin, which won't match, so the request
 * is blocked. We also accept `X-Requested-With: XMLHttpRequest` as an
 * alternative signal (used by lib/api/client.ts) — a custom header forces a
 * CORS preflight from another origin, which our server will reject.
 *
 * Edge cases handled:
 *   - Server-side calls (server actions, cron) may have no Origin → allowed if
 *     they also have no Referer (indicates non-browser caller).
 *   - `null` Origin (privacy redirects, data: URIs) is rejected.
 */
export function passesCsrfCheck(req: NextRequest): boolean {
  // Custom XHR header is sufficient — a cross-origin request cannot set it
  // without a preflight, and our server sends no permissive CORS headers.
  if (req.headers.get('x-requested-with') === 'XMLHttpRequest') return true

  const origin = req.headers.get('origin')

  // No Origin AND no Referer → non-browser caller (server action, cron, curl).
  if (!origin && !req.headers.get('referer')) return true

  // `null` string is sent by privacy redirects — reject it.
  if (!origin || origin === 'null') return false

  // Match against the deployment's own origins.
  const allowed = new Set([
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_API_URL,
    // Dev environments
    'http://localhost:3000',
    'http://localhost:3004',
    'http://localhost:3011',
  ].filter(Boolean))

  // Also accept the request's own host as origin (covers Vercel preview URLs).
  const requestOrigin = `${req.nextUrl.protocol}//${req.nextUrl.host}`
  allowed.add(requestOrigin)

  return allowed.has(origin)
}

/** Alerting must never change a response, even if the alert module misbehaves. */
function safeAlert(input: AlertInput) {
  try { reportAlertInBackground(input) } catch { /* intentionally ignored */ }
}

/**
 * Wraps an API route handler with authentication, gym resolution, rate limiting,
 * and CSRF protection.
 *
 * Ensures:
 * 1. State-changing requests pass an Origin / X-Requested-With check — blocks
 *    classic CSRF (cross-site form submissions, fetches from attacker domains)
 * 2. User is authenticated via server-side cookies
 * 3. User's gym is resolved server-side (never trusts client gym_id)
 * 4. Rate limiting is applied
 * 5. Errors are caught and returned as controlled JSON
 *
 * Usage:
 *   export const GET = withAuth('MY_ROUTE_GET', async (req, { user, gym, supabase, log }) => {
 *     // ... your handler logic
 *     return NextResponse.json({ success: true, data })
 *   })
 */
export function withAuth(
  routeName: string,
  handler: HandlerFn,
  options?: {
    rateLimit?: number
    /** Billing, account, support and logout routes stay reachable (reads and writes) for a lapsed gym so it can renew or leave. Everything else is refused for every method. */
    allowWhenExpired?: boolean
    /** Only /api/account/status: the client must learn a deactivated gym is blocked so it can sign out. A banned gym is refused everywhere else, including the allowWhenExpired set. */
    allowWhenBanned?: boolean
  }
) {
  return async (req: NextRequest) => {
    const log = apiLogger(routeName)
    // Hoisted so the catch block can say which gym/user hit the failure.
    let alertUserId: string | undefined
    let alertGymId: string | undefined
    try {
      // ── CSRF guard ─────────────────────────────────────────────────────────
      // Safe (read-only) methods are exempt. For everything else, validate that
      // the request comes from our own origin.
      if (!SAFE_METHODS.has(req.method) && !passesCsrfCheck(req)) {
        log.summary(403)
        return NextResponse.json(
          { success: false, error: { code: 'CSRF_REJECTED', message: 'Forbidden' } },
          { status: 403, headers: { 'Cache-Control': 'private, no-store' } }
        )
      }

      log.start('AUTH')
      const supabase = await createClient()
      const { data: { user }, error: authError } = await supabase.auth.getUser()
      log.end('AUTH')

      if (authError || !user) {
        log.summary(401)
        return NextResponse.json(
          { success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } },
          { status: 401, headers: { 'Cache-Control': 'private, no-store' } }
        )
      }

      alertUserId = user.id
      const rpm = options?.rateLimit ?? ROUTE_LIMITS.DEFAULT
      // Both are needed on nearly every call, so they run together. A failed gym lookup is held back until the
      // limiter has answered, so a limited caller still gets 429.
      log.start('GET_GYM')
      const [{ allowed }, gymLookup] = await Promise.all([
        checkRateLimit(user.id, routeName, rpm),
        getGymForUser(supabase, user.id)
          .then(
            gym => ({ ok: true as const, gym }),
            (error: unknown) => ({ ok: false as const, error }),
          )
          .finally(() => log.end('GET_GYM')),
      ])
      if (!allowed) {
        log.summary(429)
        return NextResponse.json(
          { success: false, error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded' } },
          { status: 429 }
        )
      }

      if (!gymLookup.ok) throw gymLookup.error
      const { gym } = gymLookup

      if (!gym) {
        log.summary(404)
        return NextResponse.json(
          { success: false, error: { code: 'NOT_FOUND', message: 'Gym not found' } },
          { status: 404 }
        )
      }

      alertGymId = gym.id

      // A lapsed or deactivated gym is locked out on the server, not only behind the UI paywall
      // (which a direct API call skips). Reads are refused too: GET endpoints return every member
      // and payment, so an expired or banned owner (or a stolen session) could otherwise keep
      // exporting tenant data. Runs after auth so an anonymous caller still gets 401.
      // allowWhenExpired only waives LAPSED billing; a deactivated gym (is_active=false, an admin
      // ban) stays refused on every route except the one that tells the client to sign out.
      const banned = gym.is_active === false
      if (banned ? !options?.allowWhenBanned : (!options?.allowWhenExpired && !gymIsWritable(gym))) {
        log.summary(403)
        // A banned gym is not offered renewal: it is disabled by the platform, not lapsed for billing.
        if (banned) return apiError(403, 'GYM_DISABLED', 'This gym account has been disabled. Contact support.')
        return apiError(403, 'SUBSCRIPTION_REQUIRED', 'Your subscription has ended. Renew to make changes.')
      }

      const ctx: AuthContext = { user, gym, supabase, log }
      const response = await handler(req, ctx)
      log.summary(response.status)
      // Handled apiError(500, ...) responses are invisible to Sentry; alert on them too.
      // Only the status is read, so the body is never consumed. 4xx never alerts.
      if (response.status >= 500) {
        safeAlert({
          key: `5xx:${routeName}`,
          severity: 'critical',
          title: `Server error in ${routeName}`,
          body: `route=${routeName} status=${response.status} gymId=${gym.id} userId=${user.id}`,
          gymId: gym.id,
        })
      }
      // Owner activity log: a successful state-changing call is a feature action. after() runs once the
      // response is sent, so it never delays it; a logging failure is logged, never thrown.
      if (!SAFE_METHODS.has(req.method) && response.status < 400) {
        const actionPath = normalizeRequestPath(req.nextUrl.pathname)
        if (actionPath !== '/api/owner/activity') {
          try {
            after(async () => {
              try {
                const { error } = await supabase.rpc('record_owner_activity', {
                  p_kind: 'action', p_path: actionPath, p_label: routeName, p_platform: null,
                })
                if (error) log.error('record_owner_activity failed', error)
              } catch (e) {
                log.error('record_owner_activity threw', e)
              }
            })
          } catch { /* after() unavailable outside a request scope; logging is best-effort */ }
        }
      }
      return response
    } catch (err: unknown) {
      log.error(`Unhandled exception in ${routeName}`, err)
      log.summary(500)
      // Message only, truncated; never the stack. Background call cannot alter the response.
      safeAlert({
        key: `5xx:${routeName}`,
        severity: 'critical',
        title: `Unhandled error in ${routeName}`,
        body: `route=${routeName} gymId=${alertGymId ?? 'unknown'} userId=${alertUserId ?? 'unknown'} error=${(err instanceof Error ? err.message : String(err)).slice(0, 300)}`,
        gymId: alertGymId ?? null,
      })
      return NextResponse.json(
        { success: false, error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } },
        { status: 500, headers: { 'Cache-Control': 'private, no-store' } }
      )
    }
  }
}

/** Helper to return a consistent JSON error response */
export function apiError(status: number, code: string, message: string) {
  return NextResponse.json(
    { success: false, error: { code, message } },
    { status, headers: { 'Cache-Control': 'private, no-store' } }
  )
}

/** Helper to return a consistent JSON success response */
export function apiSuccess(data: unknown, status = 200, meta?: Record<string, unknown>) {
  return NextResponse.json(
    { success: true, data, ...(meta ? { meta } : {}) },
    { status, headers: { 'Cache-Control': 'private, no-store' } }
  )
}

/** Validate UUID format */
export function isValidUUID(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
