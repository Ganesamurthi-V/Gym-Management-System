import { describe, it, expect, vi } from 'vitest'
import { randomBytes } from 'node:crypto'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/logger', () => ({ logger: { warn() {}, error() {}, info() {}, child() { return this } } }))

import { encryptToken, decryptToken } from '@/lib/razorpay/crypto'
import { getGymAccessToken, RazorpayNotConnectedError, type StoredRazorpayAccount, type TokenStore } from '@/lib/razorpay/tokens'
import { RazorpayOAuthError, type RazorpayTokenSet } from '@/lib/razorpay/oauth'

const key = randomBytes(32)
const GYM = '11111111-1111-4111-8111-111111111111'
const DAY = 24 * 60 * 60 * 1000
const NOW = new Date('2026-12-03T06:00:00Z')

/** In-memory twin of the gym_razorpay_accounts conditional UPDATEs. */
function memoryStore(expiresInMs: number) {
  const row: StoredRazorpayAccount & { lease: number | null } = {
    gymId: GYM,
    razorpayAccountId: 'acc_1',
    publicToken: 'rzp_pub_1',
    accessTokenEnc: encryptToken('access_1', GYM, key),
    refreshTokenEnc: encryptToken('refresh_1', GYM, key),
    accessExpiresAt: new Date(NOW.getTime() + expiresInMs).toISOString(),
    tokenVersion: 1,
    status: 'active',
    lease: null,
  }
  const store: TokenStore = {
    async read() { return { ...row } },
    async tryLease(_g, version, now, until) {
      await Promise.resolve()
      if (row.tokenVersion !== version || row.status !== 'active') return false
      if (row.lease !== null && row.lease >= now.getTime()) return false
      row.lease = until.getTime()
      return true
    },
    async saveRefreshed(_g, version, f) {
      if (row.tokenVersion !== version) return false
      Object.assign(row, { ...f, tokenVersion: version + 1, lease: null })
      return true
    },
    async releaseLease(_g, version) { if (row.tokenVersion === version) row.lease = null },
    async markReauth(_g, version) { if (row.tokenVersion === version) { row.status = 'reauth_required'; row.lease = null } },
  }
  return { row, store }
}

const freshSet = (n: number): RazorpayTokenSet => ({
  accessToken: `access_${n}`, refreshToken: `refresh_${n}`, publicToken: `rzp_pub_${n}`, expiresIn: 90 * 24 * 3600, accountId: 'acc_1',
})

describe('getGymAccessToken', () => {
  it('returns the stored token without refreshing when it has more than 7 days left', async () => {
    const { store } = memoryStore(30 * DAY)
    const refresh = vi.fn()
    const t = await getGymAccessToken(GYM, { store, refresh, key, now: () => NOW })
    expect(t).toEqual({ accessToken: 'access_1', publicToken: 'rzp_pub_1', accountId: 'acc_1' })
    expect(refresh).not.toHaveBeenCalled()
  })

  it('refreshes exactly once when many callers race inside the 7-day window', async () => {
    const { row, store } = memoryStore(3 * DAY)
    let n = 1
    const refresh = vi.fn(async (rt: string) => {
      expect(rt).toBe('refresh_1')
      await new Promise(r => setTimeout(r, 5))
      return freshSet(++n)
    })
    const results = await Promise.all(
      Array.from({ length: 5 }, () => getGymAccessToken(GYM, { store, refresh, key, now: () => NOW })),
    )
    expect(refresh).toHaveBeenCalledTimes(1)
    // Losers keep using the still-valid old token; the winner gets the new one.
    for (const r of results) expect(['access_1', 'access_2']).toContain(r.accessToken)
    expect(results.filter(r => r.accessToken === 'access_2')).toHaveLength(1)
    expect(row.tokenVersion).toBe(2)
    expect(decryptToken(row.refreshTokenEnc!, GYM, key)).toBe('refresh_2')
    expect(row.lease).toBeNull()
  })

  it('marks the account reauth_required on invalid_grant', async () => {
    const { row, store } = memoryStore(1 * DAY)
    const refresh = vi.fn(async () => { throw new RazorpayOAuthError('x', 400, 'invalid_grant') })
    await expect(getGymAccessToken(GYM, { store, refresh, key, now: () => NOW })).rejects.toBeInstanceOf(RazorpayNotConnectedError)
    expect(row.status).toBe('reauth_required')
  })

  it('keeps the current token on a transient refresh failure and frees the lease', async () => {
    const { row, store } = memoryStore(1 * DAY)
    const refresh = vi.fn(async () => { throw new Error('network') })
    const t = await getGymAccessToken(GYM, { store, refresh, key, now: () => NOW })
    expect(t.accessToken).toBe('access_1')
    expect(row.status).toBe('active')
    expect(row.lease).toBeNull()
  })

  it('treats a token that no longer decrypts (key changed) as not connected', async () => {
    const { store } = memoryStore(30 * DAY)
    await expect(getGymAccessToken(GYM, { store, key: randomBytes(32), now: () => NOW }))
      .rejects.toBeInstanceOf(RazorpayNotConnectedError)
  })

  it('refuses a gym that is not connected', async () => {
    const { row, store } = memoryStore(30 * DAY)
    row.status = 'revoked'
    await expect(getGymAccessToken(GYM, { store, key, now: () => NOW })).rejects.toBeInstanceOf(RazorpayNotConnectedError)
  })
})
