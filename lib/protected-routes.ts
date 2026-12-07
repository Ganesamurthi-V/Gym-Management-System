/**
 * lib/protected-routes.ts
 *
 * Shared route classification used by BOTH `middleware.ts` (Edge runtime) and
 * `components/layout/AppShell.tsx` (Node runtime), so the auth gate and the
 * subscription gate can never drift apart.
 *
 * Pure constants and string checks only — no imports, no DB, no Node built-ins.
 *
 * ── UNIFIED APP NOTE ────────────────────────────────────────────────────────
 * Every owner route now lives under `/owner/*` so it cannot collide with the
 * member experience under `/m/*`. `/attendance` in particular exists in both
 * products, which is why namespacing was required rather than route groups.
 */

/** Landing route for an authenticated gym owner. */
export const OWNER_HOME = '/owner/dashboard'

/** Routes that require an authenticated gym owner. */
export const PROTECTED_PREFIXES = [
  '/owner',
] as const

export const AUTH_PREFIX = '/auth'

/**
 * Auth pages that must never redirect away even when a session exists, because
 * they are part of the email-verification + password-setup flow.
 *
 * `/auth/add-phone` is the step before the gym exists: a signed-in owner with no gym
 * yet must be able to stay on it (sending them to OWNER_HOME would hit AppShell and loop).
 */
export const AUTH_SETUP_PATHS = ['/auth/setup-password', '/auth/add-phone', '/auth/blocked'] as const

/** Header the middleware uses to forward the current path to Server Components. */
export const PATHNAME_HEADER = 'x-pathname'

/** True for any route inside the owner console (including bare `/owner`). */
export function isOwnerPath(pathname: string) {
  return pathname === '/owner' || pathname.startsWith('/owner/')
}

/**
 * Pages that need the session cookie refreshed by middleware but must never be redirected by it
 * (the page decides what a signed-out or member visitor sees). Without this an owner whose access
 * token expired, but whose refresh token is valid, would look signed out to a Server Component,
 * because only middleware can write the refreshed cookies.
 */
export function isSessionRefreshOnlyPath(pathname: string) {
  return pathname === '/oauth/consent' || pathname === '/oauth/consent/'
}

export function isProtectedPath(pathname: string) {
  return isOwnerPath(pathname)
}

/**
 * Owner-namespaced routes that are exempt from the subscription paywall.
 *
 *  - `/owner/subscription` — an expired owner must still be able to reach the
 *    page that lets them renew.
 *
 * There is no admin area in this app: the platform admin is the separate gymflow-admin project.
 */
const SUBSCRIPTION_EXEMPT_PREFIXES = ['/owner/subscription'] as const

/** The renewal page: the only owner page an expired owner may stay on. */
export function isPaywallPath(pathname: string) {
  return SUBSCRIPTION_EXEMPT_PREFIXES.some((p) => pathname.startsWith(p))
}

/** The first-run setup page: the only page an owner with onboarding unfinished may stay on. */
export function isOnboardingPath(pathname: string) {
  return pathname.startsWith('/owner/onboarding')
}

/**
 * True when the subscription paywall should be enforced for this path.
 */
export function needsSubscriptionGuard(pathname: string) {
  return (
    isProtectedPath(pathname) &&
    !SUBSCRIPTION_EXEMPT_PREFIXES.some((p) => pathname.startsWith(p))
  )
}

/**
 * ── LEGACY URL MAP ──────────────────────────────────────────────────────────
 *
 * Before the merge, owner pages were served from the domain root
 * (`/dashboard`, `/members`, ...). Existing bookmarks, browser history, PWA
 * shortcuts and any WhatsApp/email links already in the wild still point there,
 * so the middleware 308-redirects them into `/owner/*` instead of 404ing.
 *
 * Deliberately does NOT include `/attendance`: that path is ambiguous now
 * (owner attendance log vs member check-in history), so it is resolved by role
 * in the middleware rather than by a blind prefix rewrite.
 */
export const LEGACY_OWNER_PREFIXES = [
  '/dashboard',
  '/members',
  '/payments',
  '/dues',
  '/reports',
  '/import',
  '/inventory',
  '/programs',
  '/member-app',
  '/account',
  '/subscription',
  '/onboarding',
] as const

/**
 * Returns the `/owner`-prefixed replacement for a legacy root-level owner URL,
 * or `null` when the path is not a legacy owner URL.
 */
export function legacyOwnerRedirect(pathname: string): string | null {
  for (const prefix of LEGACY_OWNER_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return `/owner${pathname}`
    }
  }
  return null
}
