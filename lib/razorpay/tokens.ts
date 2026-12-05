import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logger } from '@/lib/logger'
import { getTokenEncKey } from './config'
import { decryptToken, encryptToken } from './crypto'
import { refreshTokens, RazorpayOAuthError, type RazorpayTokenSet } from './oauth'

/**
 * A gym's Razorpay access token, refreshed when it is within 7 days of expiry.
 *
 * Refresh tokens are single-use: the old one dies the moment a new one is issued. Two Lambdas
 * refreshing at once would send the same refresh token; the loser gets invalid_grant, and if the
 * winner's save were overwritten the only working refresh token would be thrown away, disconnecting
 * the gym. So exactly one caller refreshes:
 *   1. a lease (refresh_lease_until) taken with a conditional UPDATE on the current token_version,
 *   2. the new pair saved only if token_version is still the one we read (compare-and-set).
 * Everyone else keeps using the current access token, which is still valid for up to 7 days.
 * invalid_grant (refresh token dead or app revoked) marks the account reauth_required.
 */

export const REFRESH_MARGIN_MS = 7 * 24 * 60 * 60 * 1000
const LEASE_MS = 30_000
const WAIT_FOR_OTHER_REFRESH_MS = 1_000
const MAX_ROUNDS = 3

export class RazorpayNotConnectedError extends Error {
  constructor(message = 'Razorpay is not connected for this gym') {
    super(message)
    this.name = 'RazorpayNotConnectedError'
  }
}

export interface StoredRazorpayAccount {
  gymId: string
  razorpayAccountId: string
  publicToken: string | null
  accessTokenEnc: string | null
  refreshTokenEnc: string | null
  accessExpiresAt: string | null
  tokenVersion: number
  status: 'active' | 'reauth_required' | 'revoked'
}

export interface RefreshedFields {
  accessTokenEnc: string
  refreshTokenEnc: string
  publicToken: string
  accessExpiresAt: string
}

/** Database access for the token logic, separated so the race handling is unit tested. */
export interface TokenStore {
  read(gymId: string): Promise<StoredRazorpayAccount | null>
  /** True only for the caller that took the lease on this exact version. */
  tryLease(gymId: string, version: number, now: Date, until: Date): Promise<boolean>
  /** Compare-and-set on version; also clears the lease. False when the version moved on. */
  saveRefreshed(gymId: string, version: number, fields: RefreshedFields): Promise<boolean>
  releaseLease(gymId: string, version: number): Promise<void>
  markReauth(gymId: string, version: number): Promise<void>
}

export interface GymAccessToken {
  accessToken: string
  publicToken: string
  accountId: string
}

export interface TokenDeps {
  store: TokenStore
  refresh?: (refreshToken: string) => Promise<RazorpayTokenSet>
  key?: Buffer
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
}

const ACCOUNT_COLUMNS =
  'gym_id, razorpay_account_id, public_token, access_token_enc, refresh_token_enc, access_expires_at, token_version, status'

/** The store backed by gym_razorpay_accounts. `admin` must be the service-role client. */
export function supabaseTokenStore(admin: SupabaseClient): TokenStore {
  const table = () => admin.from('gym_razorpay_accounts')
  return {
    async read(gymId) {
      const { data, error } = await table().select(ACCOUNT_COLUMNS).eq('gym_id', gymId).maybeSingle()
      if (error) throw new Error(`Razorpay account read failed: ${error.message}`)
      if (!data) return null
      return {
        gymId: data.gym_id,
        razorpayAccountId: data.razorpay_account_id,
        publicToken: data.public_token,
        accessTokenEnc: data.access_token_enc,
        refreshTokenEnc: data.refresh_token_enc,
        accessExpiresAt: data.access_expires_at,
        tokenVersion: data.token_version,
        status: data.status,
      }
    },
    async tryLease(gymId, version, now, until) {
      const { data, error } = await table()
        .update({ refresh_lease_until: until.toISOString() })
        .eq('gym_id', gymId)
        .eq('token_version', version)
        .eq('status', 'active')
        .or(`refresh_lease_until.is.null,refresh_lease_until.lt."${now.toISOString()}"`)
        .select('gym_id')
      if (error) throw new Error(`Razorpay refresh lease failed: ${error.message}`)
      return (data ?? []).length === 1
    },
    async saveRefreshed(gymId, version, f) {
      const { data, error } = await table()
        .update({
          access_token_enc: f.accessTokenEnc,
          refresh_token_enc: f.refreshTokenEnc,
          public_token: f.publicToken,
          access_expires_at: f.accessExpiresAt,
          token_version: version + 1,
          refresh_lease_until: null,
          updated_at: new Date().toISOString(),
        })
        .eq('gym_id', gymId)
        .eq('token_version', version)
        .select('gym_id')
      if (error) throw new Error(`Razorpay token save failed: ${error.message}`)
      return (data ?? []).length === 1
    },
    async releaseLease(gymId, version) {
      const { error } = await table().update({ refresh_lease_until: null }).eq('gym_id', gymId).eq('token_version', version)
      if (error) logger.warn('razorpay_lease_release_failed', { gymId, error: error.message })
    },
    async markReauth(gymId, version) {
      const { error } = await table()
        .update({ status: 'reauth_required', refresh_lease_until: null, updated_at: new Date().toISOString() })
        .eq('gym_id', gymId)
        .eq('token_version', version)
      if (error) logger.error('razorpay_mark_reauth_failed', { gymId, error: error.message })
    },
  }
}

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

/**
 * A token that will not decrypt (RAZORPAY_TOKEN_ENC_KEY changed, or a tampered row) can never work
 * again: treat the gym as not connected (members see no online button, verify answers 'pending')
 * instead of a gateway error on every call. The row is not marked reauth_required on purpose: one
 * wrong key in a deploy would otherwise disconnect every gym at once.
 */
function decryptOrNotConnected(enc: string, gymId: string, key: Buffer): string {
  try {
    return decryptToken(enc, gymId, key)
  } catch {
    logger.error('razorpay_token_decrypt_failed', { gymId })
    throw new RazorpayNotConnectedError('Stored Razorpay token cannot be decrypted')
  }
}

/** invalid_grant / 400 / 401 from the token endpoint: the refresh token or the app grant is gone. */
function isDeadGrant(err: unknown): boolean {
  return err instanceof RazorpayOAuthError
    && (err.code === 'invalid_grant' || err.code === 'invalid_client' || err.status === 400 || err.status === 401)
}

export async function getGymAccessToken(gymId: string, deps: TokenDeps): Promise<GymAccessToken> {
  const key = deps.key ?? getTokenEncKey()
  if (!key) throw new RazorpayNotConnectedError('Razorpay token key is not configured')
  const refresh = deps.refresh ?? refreshTokens
  const now = deps.now ?? (() => new Date())
  const sleep = deps.sleep ?? defaultSleep

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const row = await deps.store.read(gymId)
    if (!row || row.status !== 'active' || !row.accessTokenEnc || !row.refreshTokenEnc || !row.publicToken) {
      throw new RazorpayNotConnectedError()
    }
    const current: GymAccessToken = {
      accessToken: decryptOrNotConnected(row.accessTokenEnc, gymId, key),
      publicToken: row.publicToken,
      accountId: row.razorpayAccountId,
    }
    const t = now()
    const expiresAt = row.accessExpiresAt ? Date.parse(row.accessExpiresAt) : 0
    if (expiresAt - t.getTime() > REFRESH_MARGIN_MS) return current

    const leased = await deps.store.tryLease(gymId, row.tokenVersion, t, new Date(t.getTime() + LEASE_MS))
    if (!leased) {
      // Someone else is refreshing (or just did). The current token is still good until it expires.
      if (expiresAt > t.getTime()) return current
      await sleep(WAIT_FOR_OTHER_REFRESH_MS)
      continue
    }

    let fresh: RazorpayTokenSet
    try {
      fresh = await refresh(decryptOrNotConnected(row.refreshTokenEnc, gymId, key))
    } catch (err) {
      if (isDeadGrant(err)) {
        await deps.store.markReauth(gymId, row.tokenVersion)
        logger.warn('razorpay_refresh_dead_grant', { gymId })
        throw new RazorpayNotConnectedError('Razorpay connection needs to be renewed')
      }
      await deps.store.releaseLease(gymId, row.tokenVersion)
      // A transient failure: keep using the current token while it lasts.
      if (expiresAt > t.getTime()) return current
      throw err
    }

    const saved = await deps.store.saveRefreshed(gymId, row.tokenVersion, {
      accessTokenEnc: encryptToken(fresh.accessToken, gymId, key),
      refreshTokenEnc: encryptToken(fresh.refreshToken, gymId, key),
      publicToken: fresh.publicToken,
      accessExpiresAt: new Date(t.getTime() + fresh.expiresIn * 1000).toISOString(),
    })
    if (!saved) {
      // The row moved on while we held the lease (an owner reconnect or disconnect). Its tokens are
      // newer than ours; if they were invalidated by our refresh, their next refresh fails with
      // invalid_grant and marks the account reauth_required. Our fresh access token still works.
      logger.warn('razorpay_refresh_lost_write', { gymId })
    }
    return { accessToken: fresh.accessToken, publicToken: fresh.publicToken, accountId: row.razorpayAccountId }
  }
  throw new Error('Razorpay token refresh did not settle')
}
