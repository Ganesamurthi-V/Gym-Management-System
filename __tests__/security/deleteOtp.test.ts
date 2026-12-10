import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))

const store = new Map<string, string | number>()
vi.mock('@upstash/redis', () => ({
  Redis: class {
    async set(k: string, v: string) { store.set(k, v); return 'OK' }
    async get(k: string) { return store.get(k) ?? null }
    async del(k: string) { store.delete(k); return 1 }
    async incr(k: string) { const n = Number(store.get(k) ?? 0) + 1; store.set(k, n); return n }
    async expire() { return 1 }
  },
}))

import { issueDeleteOtp, verifyDeleteOtp } from '@/lib/account/delete-otp'

describe('delete OTP attempts', () => {
  beforeEach(() => store.clear())

  it('rejects the 6th guess even when it is the right code', async () => {
    const code = await issueDeleteOtp('u1')
    const wrong = code === '000000' ? '000001' : '000000'
    for (let i = 0; i < 5; i++) {
      expect((await verifyDeleteOtp('u1', wrong)).ok).toBe(false)
    }
    expect((await verifyDeleteOtp('u1', code)).ok).toBe(false)
  })

  it('re-issuing does not reset the attempt counter', async () => {
    const first = await issueDeleteOtp('u2')
    const wrong = first === '000000' ? '000001' : '000000'
    for (let i = 0; i < 4; i++) await verifyDeleteOtp('u2', wrong)
    const second = await issueDeleteOtp('u2')
    const wrong2 = second === '000000' ? '000001' : '000000'
    expect(await verifyDeleteOtp('u2', wrong2)).toEqual({ ok: false, reason: 'too_many_attempts' })
    expect((await verifyDeleteOtp('u2', second)).ok).toBe(false)
  })

  it('a successful verify clears the counter', async () => {
    const code = await issueDeleteOtp('u3')
    expect((await verifyDeleteOtp('u3', code)).ok).toBe(true)
    expect([...store.keys()].some((k) => k.includes('attempts'))).toBe(false)
  })
})
