import 'server-only'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createBearerClient } from '@/lib/supabase/bearer'
import { getSupabaseUrl } from '@/lib/supabase/env'
import { getGymForUser } from '@/lib/supabase/queries'
import { checkRateLimit } from '@/lib/rateLimit'
import { gymIsWritable } from '@/lib/subscription-utils'
import { roleFromClaims } from '@/lib/auth/roles'
import { apiLogger } from '@/lib/logger'
import type { McpAuthResult } from '@/lib/mcp/types'

/** Asymmetric only: a shared-secret (HS256) token could be forged by anyone who knows the secret. */
const ALLOWED_ALGS = ['ES256', 'RS256']
const MCP_RPM = 60

type GymRow = NonNullable<Awaited<ReturnType<typeof getGymForUser>>>

export type McpAuthDeps = {
  getKey: JWTVerifyGetKey
  issuer: string
  createClient?: (token: string) => SupabaseClient
  getGym?: (supabase: SupabaseClient, userId: string) => Promise<GymRow | null>
  rateLimit?: (userId: string) => Promise<boolean>
}

const fail = (status: 401 | 403 | 429, code: string, message: string): McpAuthResult =>
  ({ ok: false, status, code, message })

const UNAUTHORIZED = () => fail(401, 'UNAUTHORIZED', 'Missing or invalid access token')

/**
 * Builds the authenticator. Injectable so tests need no network; production uses the default below.
 * Mirrors withAuth's gating (banned, lapsed) because a connector token must not outlive the paywall.
 */
export function createMcpAuthenticator(deps: McpAuthDeps) {
  const makeClient = deps.createClient ?? createBearerClient
  const getGym = deps.getGym ?? getGymForUser
  const rateLimit = deps.rateLimit ?? (async (userId: string) => (await checkRateLimit(userId, 'MCP', MCP_RPM)).allowed)

  return async function authenticate(req: Request): Promise<McpAuthResult> {
    const header = req.headers.get('authorization') ?? ''
    const match = /^Bearer\s+(\S+)$/i.exec(header)
    if (!match) return UNAUTHORIZED()
    const token = match[1]

    let payload: Awaited<ReturnType<typeof jwtVerify>>['payload']
    try {
      ;({ payload } = await jwtVerify(token, deps.getKey, {
        issuer: deps.issuer,
        audience: 'authenticated',
        algorithms: ALLOWED_ALGS,
      }))
    } catch {
      return UNAUTHORIZED()
    }

    // Supabase docs disagree on whether the user id is `sub` or `user_id`; accept both.
    const userId = [payload.sub, payload.user_id].find((v): v is string => typeof v === 'string' && v.length > 0)
    // Only tokens minted by the OAuth server carry client_id; this rejects ordinary web-session tokens.
    const clientId = payload.client_id
    if (!userId || typeof clientId !== 'string' || clientId.length === 0) return UNAUTHORIZED()

    // Role is a routing signal, but a member account must never reach the owner connector.
    if (roleFromClaims(payload as Parameters<typeof roleFromClaims>[0]) === 'member') {
      return fail(403, 'FORBIDDEN', 'Members cannot use the AI connector')
    }

    if (!(await rateLimit(userId))) return fail(429, 'RATE_LIMITED', 'Rate limit exceeded')

    const supabase = makeClient(token)
    const gym = await getGym(supabase, userId)
    if (!gym) return fail(403, 'NO_GYM', 'No gym is linked to this account')

    if (gym.is_active === false) return fail(403, 'GYM_DISABLED', 'This gym account has been disabled. Contact support.')
    if (!gymIsWritable(gym)) return fail(403, 'SUBSCRIPTION_REQUIRED', 'Your subscription has ended. Renew to use the AI connector.')

    // Separate query, not in getGymForUser's select: that one feeds every owner route and the column
    // may not exist on a database that has not run the migration yet.
    const { data: flag, error: flagError } = await supabase
      .from('gyms')
      .select('ai_connector_enabled')
      .eq('id', gym.id)
      .single()
    // Fail closed: an unreadable flag is treated as off.
    if (flagError || !flag || flag.ai_connector_enabled !== true) {
      return fail(403, 'AI_CONNECTOR_DISABLED', 'The AI connector is switched off for this gym. Turn it on in GymFlow under Integrations.')
    }

    return {
      ok: true,
      ctx: { userId, clientId, gym: { id: gym.id, name: gym.name }, supabase, log: apiLogger('MCP') },
    }
  }
}

let defaultAuthenticator: ReturnType<typeof createMcpAuthenticator> | null = null

/** Default authenticator, built lazily so importing this module needs no env. JWKS is fetched once and cached by jose. */
function getDefaultAuthenticator() {
  if (!defaultAuthenticator) {
    const issuer = `${getSupabaseUrl().replace(/\/+$/, '')}/auth/v1`
    defaultAuthenticator = createMcpAuthenticator({
      issuer,
      getKey: createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)),
    })
  }
  return defaultAuthenticator
}

export function authenticateMcpRequest(req: Request): Promise<McpAuthResult> {
  return getDefaultAuthenticator()(req)
}

export { mcpResourceUrl, mcpResourceMetadataUrl, mcpChallengeHeaders } from '@/lib/mcp/resource'
