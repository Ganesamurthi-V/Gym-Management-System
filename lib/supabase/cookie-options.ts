/**
 * Cookie attributes for the Supabase session cookies.
 *
 * @supabase/ssr defaults to httpOnly:false so a browser client can read the session. This app has no
 * browser Supabase client (see lib/supabase/env.ts), so nothing in the page needs to read these cookies and
 * script-readable tokens would only help an XSS attacker. ssr merges these over its own defaults, so its
 * maxAge is kept.
 *
 * Import-free on purpose: middleware (Edge) imports this too.
 */
export const SUPABASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
}
