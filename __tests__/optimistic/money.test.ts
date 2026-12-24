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
    first.slot.current = null // answered
    const second = claimMoneyKey(slots, 'a', payload, 0)
    expect(second.key).not.toBe(first.key)
    expect(second.newPending).toBe(0)
  })

  it('keeps members apart', () => {
    const slots: MoneySlots = new Map()
    const a = claimMoneyKey(slots, 'a', payload, 500)
    const b = claimMoneyKey(slots, 'b', { member_id: 'b', amount: 500 }, 0)
    b.slot.current = null
    expect(claimMoneyKey(slots, 'a', payload, 500).key).toBe(a.key)
  })
})

describe('postMoney', () => {
  afterEach(() => vi.unstubAllGlobals())
  const respond = (status: number, body: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })))
  const slot = () => ({ current: null })

  it('returns the data on success', async () => {
    respond(200, JSON.stringify({ success: true, data: { new_pending: 5 } }))
    await expect(postMoney('/x', {}, slot())).resolves.toEqual({ duplicate: false, again: false, data: { new_pending: 5 } })
  })
  it('treats DUPLICATE_REQUEST as saved', async () => {
    respond(409, JSON.stringify({ success: false, error: { code: 'DUPLICATE_REQUEST' } }))
    await expect(postMoney('/x', {}, slot())).resolves.toEqual({ duplicate: true, again: false, data: null })
  })
  it('throws the server code and message, also for other 409s', async () => {
    respond(409, JSON.stringify({ success: false, error: { code: 'NOTHING_DUE', message: 'No pending amount' } }))
    await expect(postMoney('/x', {}, slot())).rejects.toMatchObject({ status: 409, code: 'NOTHING_DUE', message: 'No pending amount' })
  })
})
