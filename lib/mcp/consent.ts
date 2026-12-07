/**
 * Pure helpers for the OAuth consent page. No imports so they can be unit tested and reused.
 */

/** Only these AI clients may be sent an authorization code. Exact host match, https only. */
const ALLOWED_REDIRECT_HOSTS = new Set(['claude.ai', 'chatgpt.com'])

/**
 * Pinned to the exact callback paths each client uses, so a code is never sent to some other page on
 * an allowlisted host (an open redirect or user-content page there would leak it).
 */
const ALLOWED_REDIRECT_PATHS: Record<string, (path: string) => boolean> = {
  'claude.ai': p => p === '/api/mcp/auth_callback',
  'chatgpt.com': p => p === '/connector_platform_oauth_redirect' || /^\/connector\/oauth\/[A-Za-z0-9_-]+$/.test(p),
}

/**
 * True when `url` is an https URL on an allowlisted host with no embedded credentials or custom port,
 * and whose path is one of that host's callback paths. The path is checked on the raw string:
 * `new URL` would silently resolve `/a/../b` and `%2e%2e`, hiding a traversal from the check.
 */
export function isAllowedRedirectUrl(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.port ||
      !ALLOWED_REDIRECT_HOSTS.has(u.hostname)
    ) {
      return false
    }
    const rawPath = /^https:\/\/[^/?#]*([^?#]*)/i.exec(url)?.[1] ?? ''
    // The raw path and the parsed path must agree: a backslash in the authority (`claude.ai\@x/...`)
    // or any normalisation would otherwise let the raw string pass while the browser goes elsewhere.
    if (u.pathname !== rawPath) return false
    return ALLOWED_REDIRECT_PATHS[u.hostname](rawPath)
  } catch {
    return false
  }
}

/** Host to show the owner, or null for an unparseable URL. */
export function redirectHost(url: string | null | undefined): string | null {
  try {
    return url ? new URL(url).host : null
  } catch {
    return null
  }
}

/**
 * Validates a post-login return path: only the consent page itself, same origin, with a UUID-ish
 * authorization_id. Used by the login page so `?next=` can never become an open redirect.
 */
export function safeConsentReturn(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return null
  try {
    const u = new URL(value, 'https://app.invalid')
    if (u.origin !== 'https://app.invalid' || u.pathname !== '/oauth/consent') return null
    const id = u.searchParams.get('authorization_id')
    if (!id || !/^[A-Za-z0-9_-]{8,128}$/.test(id)) return null
    return `/oauth/consent?authorization_id=${encodeURIComponent(id)}`
  } catch {
    return null
  }
}
