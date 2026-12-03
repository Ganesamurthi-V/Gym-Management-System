import 'server-only'

/**
 * Razorpay Connect feature switch and settings. Off by default: every route 404s and no UI shows
 * until all four secrets are set, so a deploy with them unset is exactly today's app.
 */

export type RazorpayMode = 'test' | 'live'

const env = (name: string): string => (process.env[name] ?? '').trim()

/** The 32-byte AES key from RAZORPAY_TOKEN_ENC_KEY (base64), or null when unset or the wrong size. */
export function getTokenEncKey(): Buffer | null {
  const raw = env('RAZORPAY_TOKEN_ENC_KEY')
  if (!raw) return null
  const key = Buffer.from(raw, 'base64')
  return key.length === 32 ? key : null
}

export function isRazorpayConfigured(): boolean {
  return Boolean(
    env('RAZORPAY_CLIENT_ID') &&
    env('RAZORPAY_CLIENT_SECRET') &&
    env('RAZORPAY_WEBHOOK_SECRET') &&
    getTokenEncKey(),
  )
}

/** Configured AND (no pilot list, or the gym is on it). The list is comma separated gym ids. */
export function isRazorpayEnabledForGym(gymId: string): boolean {
  if (!isRazorpayConfigured()) return false
  const pilot = env('RAZORPAY_PILOT_GYM_IDS')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  return pilot.length === 0 || pilot.includes(gymId)
}

/** Sent as `mode` in the token exchange. Anything but 'test' is live, so a typo never fakes payments. */
export function razorpayMode(): RazorpayMode {
  return env('RAZORPAY_MODE') === 'test' ? 'test' : 'live'
}

export function getRazorpayClientCredentials(): { clientId: string; clientSecret: string } {
  return { clientId: env('RAZORPAY_CLIENT_ID'), clientSecret: env('RAZORPAY_CLIENT_SECRET') }
}

export function getRazorpayWebhookSecret(): string {
  return env('RAZORPAY_WEBHOOK_SECRET')
}

/**
 * Must equal a redirect URI registered on the Razorpay OAuth app, so it comes from the configured
 * app URL; the request origin is only a fallback for a local setup without NEXT_PUBLIC_APP_URL.
 */
export function razorpayRedirectUri(fallbackOrigin: string): string {
  // In dev, .env.local often points NEXT_PUBLIC_APP_URL at production, which would send the owner back
  // to the live site after consent. Use the origin they are actually on. Production keeps the env value,
  // because behind CloudFront the request origin is not reliably the public host.
  const preferred = process.env.NODE_ENV === 'production' ? env('NEXT_PUBLIC_APP_URL') : ''
  const base = (preferred || fallbackOrigin).replace(/\/$/, '')
  return `${base}/api/owner/razorpay/callback`
}
