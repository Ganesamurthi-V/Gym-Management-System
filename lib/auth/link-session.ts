/**
 * The email inside a Supabase access token, so an emailed sign-in link can say which
 * account it is for before anything is sent to the server.
 *
 * DISPLAY ONLY. The signature is not checked, so this is never an authorization
 * decision: /api/auth/set-session is what validates the tokens.
 */
export function emailFromAccessToken(token: string): string | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const binary = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
    // atob yields one char per byte; decode those bytes as UTF-8.
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    const payload = JSON.parse(new TextDecoder().decode(bytes))
    const email: unknown = payload?.email
    return typeof email === 'string' && email ? email : null
  } catch {
    return null
  }
}
