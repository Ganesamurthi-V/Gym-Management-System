import 'server-only'
import { getRazorpayClientCredentials, razorpayMode, type RazorpayMode } from './config'

const AUTH_BASE = 'https://auth.razorpay.com'
const TIMEOUT_MS = 10_000

export interface RazorpayTokenSet {
  accessToken: string
  refreshToken: string
  publicToken: string
  /** Seconds from now (about 90 days). */
  expiresIn: number
  accountId: string
}

/** A failure from auth.razorpay.com. `code` is the OAuth error (e.g. 'invalid_grant') when given. */
export class RazorpayOAuthError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null) {
    super(message)
    this.name = 'RazorpayOAuthError'
  }
}

export function buildAuthorizeUrl({ state, redirectUri }: { state: string; redirectUri: string }): string {
  const { clientId } = getRazorpayClientCredentials()
  const url = new URL(`${AUTH_BASE}/authorize`)
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('scope', 'read_write')
  url.searchParams.set('state', state)
  return url.toString()
}

async function postJson(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch(`${AUTH_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  let json: Record<string, unknown> = {}
  try { json = (await res.json()) as Record<string, unknown> } catch { /* non-JSON error body */ }
  if (!res.ok) {
    // Never include the body in the message: it may echo the token we sent.
    const code = typeof json.error === 'string' ? json.error : null
    throw new RazorpayOAuthError(`Razorpay OAuth ${path} failed with ${res.status}`, res.status, code)
  }
  return json
}

function toTokenSet(json: Record<string, unknown>): RazorpayTokenSet {
  const accessToken = json.access_token
  const refreshToken = json.refresh_token
  const publicToken = json.public_token
  const accountId = json.razorpay_account_id
  const expiresIn = Number(json.expires_in)
  if (typeof accessToken !== 'string' || typeof refreshToken !== 'string' || typeof publicToken !== 'string'
      || typeof accountId !== 'string' || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new RazorpayOAuthError('Razorpay OAuth token response is incomplete', 502, null)
  }
  return { accessToken, refreshToken, publicToken, accountId, expiresIn }
}

export async function exchangeCode({ code, redirectUri }: { code: string; redirectUri: string }): Promise<RazorpayTokenSet & { mode: RazorpayMode }> {
  const { clientId, clientSecret } = getRazorpayClientCredentials()
  const mode = razorpayMode()
  const json = await postJson('/token', {
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code,
    mode,
  })
  return { ...toTokenSet(json), mode }
}

/** The old refresh token stops working as soon as this succeeds (single-use rotation). */
export async function refreshTokens(refreshToken: string): Promise<RazorpayTokenSet> {
  const { clientId, clientSecret } = getRazorpayClientCredentials()
  const json = await postJson('/token', {
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  })
  return toTokenSet(json)
}

export async function revokeToken(token: string, hint: 'access_token' | 'refresh_token'): Promise<void> {
  const { clientId, clientSecret } = getRazorpayClientCredentials()
  await postJson('/revoke', { client_id: clientId, client_secret: clientSecret, token_type_hint: hint, token })
}
