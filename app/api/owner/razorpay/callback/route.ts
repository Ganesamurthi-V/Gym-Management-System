import { NextRequest, NextResponse } from 'next/server'
import { Redis } from '@upstash/redis'
import { getAuthUser, getGymCore } from '@/lib/dal'
import { createAdminClient } from '@/lib/supabase/admin'
import { assertGymWritable } from '@/lib/subscriptionGuard'
import { apiLogger } from '@/lib/logger'
import { getTokenEncKey, isRazorpayEnabledForGym, razorpayRedirectUri } from '@/lib/razorpay/config'
import { exchangeCode } from '@/lib/razorpay/oauth'
import { encryptToken } from '@/lib/razorpay/crypto'
import type { RazorpayConnectErrorReason } from '@/types/razorpay'

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
})

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const
const RAZORPAY_STATE_COOKIE = 'gf_razorpay_state'

function finish(req: NextRequest, query: string) {
  const res = NextResponse.redirect(new URL(`/owner/account/integrations?${query}`, req.nextUrl.origin), { headers: NO_STORE })
  res.cookies.delete({ name: RAZORPAY_STATE_COOKIE, path: '/api/owner/razorpay' })
  return res
}
const fail = (req: NextRequest, reason: RazorpayConnectErrorReason) => finish(req, `razorpay=error&reason=${reason}`)

/**
 * GET /api/owner/razorpay/callback — Razorpay sends the owner back here after consent.
 *
 * Every failure redirects to /owner/account/integrations?razorpay=error&reason=<code>; the real reason is logged
 * server-side only. Tokens are encrypted (gym id as AAD) before they touch the database, and are never
 * logged. A Razorpay account already linked to another gym is refused.
 */
export async function GET(req: NextRequest) {
  const log = apiLogger('owner/razorpay/callback')
  try {
    const { user } = await getAuthUser()
    if (!user) return NextResponse.redirect(new URL('/auth/login', req.nextUrl.origin), { headers: NO_STORE })

    const params = req.nextUrl.searchParams
    if (params.get('error')) {
      log.info('razorpay returned an error', { error: params.get('error') })
      return fail(req, 'denied')
    }

    const code = params.get('code')
    const state = params.get('state')
    const cookieState = req.cookies.get(RAZORPAY_STATE_COOKIE)?.value
    if (!code || !state || !cookieState || state !== cookieState) {
      log.warn('state missing or mismatched')
      return fail(req, 'state')
    }

    // Single use: delete before the exchange so a replayed callback finds nothing.
    const stateKey = `razorpay-oauth:${state}`
    const stored = await redis.get<{ userId?: string; gymId?: string }>(stateKey)
    await redis.del(stateKey)
    if (!stored?.userId || !stored.gymId || stored.userId !== user.id) {
      log.warn('state not found, expired or for another user')
      return fail(req, 'state')
    }

    // The gym is resolved again from the session, never taken from the state alone.
    const { gym } = await getGymCore(user.id)
    if (!gym || gym.id !== stored.gymId) return fail(req, 'state')
    const key = getTokenEncKey()
    if (!key || assertGymWritable(gym) !== null || !isRazorpayEnabledForGym(gym.id)) return fail(req, 'not_available')

    let tokens: Awaited<ReturnType<typeof exchangeCode>>
    try {
      tokens = await exchangeCode({ code, redirectUri: razorpayRedirectUri(req.nextUrl.origin) })
    } catch (err) {
      log.error('razorpay code exchange failed', err)
      return fail(req, 'exchange')
    }

    // Service role from here: gym_razorpay_accounts has no client access. Scoped by the session's gym.
    const admin = createAdminClient()
    const { data: other, error: otherError } = await admin
      .from('gym_razorpay_accounts')
      .select('gym_id')
      .eq('razorpay_account_id', tokens.accountId)
      .neq('gym_id', gym.id)
      .neq('status', 'revoked')
      .limit(1)
      .maybeSingle()
    if (otherError) throw new Error(`account lookup failed: ${otherError.message}`)
    if (other) {
      log.warn('razorpay account already linked to another gym', { gymId: gym.id })
      return fail(req, 'in_use')
    }

    const { data: existing, error: existingError } = await admin
      .from('gym_razorpay_accounts')
      .select('token_version')
      .eq('gym_id', gym.id)
      .maybeSingle()
    if (existingError) throw new Error(`existing row read failed: ${existingError.message}`)

    const now = new Date()
    const { error: saveError } = await admin.from('gym_razorpay_accounts').upsert({
      gym_id: gym.id,
      razorpay_account_id: tokens.accountId,
      public_token: tokens.publicToken,
      access_token_enc: encryptToken(tokens.accessToken, gym.id, key),
      refresh_token_enc: encryptToken(tokens.refreshToken, gym.id, key),
      access_expires_at: new Date(now.getTime() + tokens.expiresIn * 1000).toISOString(),
      // A new version invalidates any refresh in flight against the old tokens (its save is a CAS).
      token_version: (existing?.token_version ?? 0) + 1,
      refresh_lease_until: null,
      status: 'active',
      mode: tokens.mode,
      connected_at: now.toISOString(),
      updated_at: now.toISOString(),
    }, { onConflict: 'gym_id' })
    if (saveError) {
      // Two gyms finishing the same account at once: the partial unique index decides.
      if (saveError.code === '23505') return fail(req, 'in_use')
      throw new Error(`token save failed: ${saveError.message}`)
    }

    log.info('razorpay connected', { gymId: gym.id, mode: tokens.mode })
    return finish(req, 'razorpay=connected')
  } catch (err) {
    log.error('razorpay callback failed', err)
    return fail(req, 'exchange')
  }
}
