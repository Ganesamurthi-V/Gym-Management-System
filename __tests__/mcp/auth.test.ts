import { describe, it, expect, vi, beforeAll } from 'vitest'
import { SignJWT, generateKeyPair, type KeyLike } from 'jose'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/rateLimit', () => ({ checkRateLimit: async () => ({ allowed: true }), ROUTE_LIMITS: { DEFAULT: 30 } }))
vi.mock('@/lib/logger', () => ({
  apiLogger: () => ({ start() {}, end() {}, summary() {}, error() {}, warn() {}, info() {} }),
}))

import { createMcpAuthenticator } from '@/lib/mcp/auth'
import { mcpChallengeHeaders, mcpResourceUrl } from '@/lib/mcp/resource'

const ISSUER = 'https://proj.supabase.co/auth/v1'
const FUTURE = '2999-01-01T00:00:00.000Z'
const GYM = {
  id: 'g1', name: 'Iron Gym', is_active: true, subscription_status: 'active', plan_type: 'monthly',
  trial_ends_at: null, subscription_ends_at: FUTURE,
}

let priv: KeyLike
let pub: KeyLike

beforeAll(async () => {
  ;({ privateKey: priv, publicKey: pub } = await generateKeyPair('ES256'))
})

type Opts = { alg?: string; iss?: string; aud?: string; exp?: string | number; claims?: Record<string, unknown>; secret?: boolean }
async function token(o: Opts = {}) {
  const claims = { sub: 'u1', client_id: 'client-1', ...(o.claims ?? {}) }
  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: o.alg ?? 'ES256' })
    .setIssuer(o.iss ?? ISSUER)
    .setAudience(o.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(o.exp ?? '1h')
  return jwt.sign(o.secret ? new TextEncoder().encode('x'.repeat(32)) : priv)
}

const req = (t?: string, scheme = 'Bearer') =>
  new Request('http://localhost/api/mcp', { method: 'POST', headers: t ? { authorization: `${scheme} ${t}` } : {} })

type Flag = { data: { ai_connector_enabled: boolean } | null; error: unknown }
function auth(over: { gym?: unknown; flag?: Flag; allowed?: boolean } = {}) {
  const flag: Flag = over.flag ?? { data: { ai_connector_enabled: true }, error: null }
  const client = { from: () => ({ select: () => ({ eq: () => ({ single: async () => flag }) }) }) }
  return createMcpAuthenticator({
    getKey: async () => pub,
    issuer: ISSUER,
    createClient: () => client as never,
    getGym: async () => ('gym' in over ? over.gym : GYM) as never,
    rateLimit: async () => over.allowed ?? true,
  })
}

describe('authenticateMcpRequest', () => {
  it('rejects a missing header', async () => {
    expect(await auth()(req())).toMatchObject({ ok: false, status: 401, code: 'UNAUTHORIZED' })
  })
  it('rejects a malformed header', async () => {
    expect(await auth()(req('abc', 'Basic'))).toMatchObject({ ok: false, status: 401 })
    expect(await auth()(req('not-a-jwt'))).toMatchObject({ ok: false, status: 401 })
  })
  it('rejects a wrong issuer', async () => {
    expect(await auth()(req(await token({ iss: 'https://evil.example/auth/v1' })))).toMatchObject({ ok: false, status: 401 })
  })
  it('rejects a wrong audience', async () => {
    expect(await auth()(req(await token({ aud: 'other' })))).toMatchObject({ ok: false, status: 401 })
  })
  it('rejects an expired token', async () => {
    expect(await auth()(req(await token({ exp: Math.floor(Date.now() / 1000) - 120 })))).toMatchObject({ ok: false, status: 401 })
  })
  it('rejects an HS256 token', async () => {
    expect(await auth()(req(await token({ alg: 'HS256', secret: true })))).toMatchObject({ ok: false, status: 401 })
  })
  it('rejects a token without client_id (ordinary web session)', async () => {
    expect(await auth()(req(await token({ claims: { client_id: undefined } })))).toMatchObject({ ok: false, status: 401 })
    expect(await auth()(req(await token({ claims: { client_id: '' } })))).toMatchObject({ ok: false, status: 401 })
  })
  it('rejects a member', async () => {
    const t = await token({ claims: { user_metadata: { role: 'member' } } })
    expect(await auth()(req(t))).toMatchObject({ ok: false, status: 403, code: 'FORBIDDEN' })
  })
  it('refuses when there is no gym', async () => {
    expect(await auth({ gym: null })(req(await token()))).toMatchObject({ ok: false, status: 403, code: 'NO_GYM' })
  })
  it('refuses a banned gym', async () => {
    expect(await auth({ gym: { ...GYM, is_active: false } })(req(await token()))).toMatchObject({ ok: false, status: 403, code: 'GYM_DISABLED' })
  })
  it('refuses a lapsed gym', async () => {
    const gym = { ...GYM, subscription_status: 'expired', subscription_ends_at: '2020-01-01T00:00:00.000Z' }
    expect(await auth({ gym })(req(await token()))).toMatchObject({ ok: false, status: 403, code: 'SUBSCRIPTION_REQUIRED' })
  })
  it('refuses when the connector flag is off', async () => {
    const flag = { data: { ai_connector_enabled: false }, error: null }
    expect(await auth({ flag })(req(await token()))).toMatchObject({ ok: false, status: 403, code: 'AI_CONNECTOR_DISABLED' })
  })
  it('fails closed when the flag query errors', async () => {
    const flag = { data: null, error: { message: 'boom' } }
    expect(await auth({ flag })(req(await token()))).toMatchObject({ ok: false, status: 403, code: 'AI_CONNECTOR_DISABLED' })
  })
  it('returns 429 when rate limited', async () => {
    expect(await auth({ allowed: false })(req(await token()))).toMatchObject({ ok: false, status: 429, code: 'RATE_LIMITED' })
  })
  it('accepts a valid owner token and builds the context', async () => {
    const r = await auth()(req(await token()))
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.ctx.userId).toBe('u1')
      expect(r.ctx.clientId).toBe('client-1')
      expect(r.ctx.gym).toEqual({ id: 'g1', name: 'Iron Gym' })
      expect(r.ctx.supabase).toBeDefined()
    }
  })
  it('falls back to user_id when sub is absent', async () => {
    const r = await auth()(req(await token({ claims: { sub: undefined, user_id: 'u9' } })))
    expect(r.ok && r.ctx.userId).toBe('u9')
  })
})

describe('challenge helpers', () => {
  it('points the WWW-Authenticate header at the path-inserted metadata URL', () => {
    expect(mcpResourceUrl()).toMatch(/\/api\/mcp$/)
    const h = mcpChallengeHeaders()
    expect(h['WWW-Authenticate']).toMatch(/^Bearer resource_metadata="https?:\/\/[^"]+\/\.well-known\/oauth-protected-resource\/api\/mcp"$/)
    expect(h['Cache-Control']).toBe('private, no-store')
  })
})
