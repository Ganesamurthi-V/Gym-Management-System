import { afterEach, describe, expect, it, vi } from 'vitest'
import { claimMoneyKey, decideRequest, planCollection, postMoney, setBalance, sumPending, type MoneySlots } from '@/lib/optimistic/money'
import type { OwnerRenewalRequest } from '@/types/renewal'

const rows = [{ id: 'a', pending_amount: 1000 }, { id: 'b', pending_amount: 300 }]

describe('planCollection', () => {
  it('works in whole rupees and never goes below zero', () => {
    expect(planCollection(1000, 400)).toEqual({ collect: 400, newPending: 600 })
    expect(planCollection(1000, 5000)).toEqual({ collect: 1000, newPending: 0 })
    expect(planCollection(1000, 400.9)).toEqual({ collect: 400, newPending: 600 })
  })
  it('records nothing for empty, zero, negative or settled balances', () => {
    for (const entered of [NaN, 0, -5, 0.5]) expect(planCollection(1000, entered)).toBeNull()
    expect(planCollection(0, 100)).toBeNull()
  })
})

describe('setBalance', () => {
  it('moves the total with the row, idempotently, and drops a cleared member', () => {
    const partial = setBalance(rows, 'a', 600)
    expect(sumPending(partial)).toBe(900)
    expect(setBalance(partial, 'a', 600)).toEqual(partial)
    expect(setBalance(rows, 'a', 0)).toEqual([rows[1]])
    expect(sumPending(rows)).toBe(1300)
  })
})

describe('claimMoneyKey', () => {
  const payload = { member_id: 'a', amount: 500 }

  it('reuses the key and the expected balance for a retry without a response', () => {
    const slots: MoneySlots = new Map()
    const first = claimMoneyKey(slots, 'a', payload, 500)
    // The list was refreshed to 500 pending; the retry must not show 0.
    const retry = claimMoneyKey(slots, 'a', payload, 0)
    expect(retry).toMatchObject({ key: first.key, newPending: 500 })
  })

  it('mints a new key for a second identical payment after the first was answered', () => {
    const slots: MoneySlots = new Map()
    const first = claimMoneyKey(slots, 'a', payload, 500)
    first.release()
    const second = claimMoneyKey(slots, 'a', payload, 0)
    expect(second.key).not.toBe(first.key)
    expect(second.newPending).toBe(0)
  })

  it('keeps members apart', () => {
    const slots: MoneySlots = new Map()
    const a = claimMoneyKey(slots, 'a', payload, 500)
    const b = claimMoneyKey(slots, 'b', { member_id: 'b', amount: 500 }, 0)
    b.release()
    expect(claimMoneyKey(slots, 'a', payload, 500).key).toBe(a.key)
  })
})

describe('postMoney', () => {
  afterEach(() => vi.unstubAllGlobals())
  const respond = (status: number, body: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })))

  it('returns the data on success', async () => {
    respond(200, JSON.stringify({ success: true, data: { new_pending: 5 } }))
    const answered = vi.fn()
    await expect(postMoney('/x', {}, 'k', answered)).resolves.toEqual({ duplicate: false, data: { new_pending: 5 } })
    expect(answered).toHaveBeenCalledOnce()
  })
  it('treats DUPLICATE_REQUEST as saved', async () => {
    respond(409, JSON.stringify({ success: false, error: { code: 'DUPLICATE_REQUEST' } }))
    await expect(postMoney('/x', {}, 'k', () => {})).resolves.toEqual({ duplicate: true, data: null })
  })
  it('throws the server code and message, also for other 409s', async () => {
    respond(409, JSON.stringify({ success: false, error: { code: 'NOTHING_DUE', message: 'No pending amount' } }))
    await expect(postMoney('/x', {}, 'k', () => {})).rejects.toMatchObject({ status: 409, code: 'NOTHING_DUE', message: 'No pending amount' })
  })
  it('keeps the key on a gateway error page, because the money may have been recorded', async () => {
    respond(502, '<html>Bad gateway</html>')
    const answered = vi.fn()
    await expect(postMoney('/x', {}, 'k', answered)).rejects.toMatchObject({ status: 502, code: 'UNKNOWN' })
    expect(answered).not.toHaveBeenCalled()
  })
  it('releases the key when our own server says it failed', async () => {
    respond(500, JSON.stringify({ success: false, error: { code: 'DATABASE_ERROR', message: 'No' } }))
    const answered = vi.fn()
    await expect(postMoney('/x', {}, 'k', answered)).rejects.toMatchObject({ status: 500 })
    expect(answered).toHaveBeenCalledOnce()
  })
  it('lets a dropped connection through and keeps the key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const answered = vi.fn()
    await expect(postMoney('/x', {}, 'k', answered)).rejects.toBeInstanceOf(TypeError)
    expect(answered).not.toHaveBeenCalled()
  })
})

describe('decideRequest', () => {
  const req = { id: 'r2', status: 'pending', rejectReason: null, reviewedAt: null } as OwnerRenewalRequest
  const lists = { pending: [{ ...req, id: 'r1' }, req], reviewed: [{ ...req, id: 'r0', status: 'approved' as const }] }

  it('moves the request to the top of reviewed, idempotently, leaving the input alone', () => {
    const decision = { status: 'rejected' as const, reviewedAt: '2026-01-01T00:00:00Z', rejectReason: 'No money' }
    const next = decideRequest(lists, req, decision)
    expect(next.pending.map(r => r.id)).toEqual(['r1'])
    expect(next.reviewed.map(r => r.id)).toEqual(['r2', 'r0'])
    expect(next.reviewed[0]).toMatchObject(decision)
    expect(decideRequest(next, req, decision)).toEqual(next)
    expect(lists.pending.map(r => r.id)).toEqual(['r1', 'r2'])
  })
})
