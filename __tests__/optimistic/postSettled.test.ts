import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { idempotencyKeyFor, newSubmission, postOnce, postSettled, type IdempotencySlot } from '@/lib/api/idempotency-client'

/**
 * A tiny server with our key rules (lib/api/idempotency.ts) behind a connection that can lose the request, lose
 * the reply, or answer with a gateway page.
 */
type Fault = 'reply cut half way' | 'request lost' | 'reply lost' | '502 after saving' | '502 before saving' | 'refused' | 'signed out' | null
let saved: string[], keys: Map<string, string>, faults: Fault[], asked: number
const json = (status: number, code: string) => new Response(JSON.stringify({ error: { code } }), { status })

beforeEach(() => {
  saved = []; keys = new Map(); faults = []; asked = 0
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('fetch', vi.fn(async (_: string, init: { body: string; headers: Record<string, string> }) => {
    const key = init.headers['Idempotency-Key'], checking = '1' === init.headers['Idempotency-Check']
    const fault = faults.shift() ?? null
    if (fault === 'request lost') throw new TypeError('Failed to fetch')
    if (fault === '502 before saving') return new Response('<html>', { status: 502 })
    if (fault === 'signed out') return json(401, 'UNAUTHORIZED')
    const state = keys.get(key)
    let res: Response
    if (checking) {
      asked++
      if (!state) keys.set(key, 'cancelled')
      res = !state || state === 'cancelled' ? json(410, 'NOT_SAVED') : json(409, 'DUPLICATE_REQUEST')
    } else if (state) res = json(409, state === 'cancelled' ? 'CANCELLED_REQUEST' : 'DUPLICATE_REQUEST')
    else if (fault === 'refused') res = json(500, 'DATABASE_ERROR')
    else { saved.push(init.body); keys.set(key, 'done'); res = new Response('{"ok":true}') }
    if (fault === 'reply cut half way') {
      return new Response(new ReadableStream({ start: c => { c.enqueue(new TextEncoder().encode('{"o')); c.error(new TypeError('network error')) } }), { status: res.status })
    }
    if (fault === 'reply lost') throw new TypeError('Failed to fetch')
    return fault === '502 after saving' ? new Response('<html>', { status: 502 }) : res
  }))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const cash = { amount: 500, mode: 'cash' }, upi = { amount: 500, mode: 'upi' }
const run = async <T>(p: Promise<T>) => { const r = p.catch((e: unknown) => e); await vi.runAllTimersAsync(); return r }

describe('postSettled', () => {
  it.each(['reply lost', '502 after saving', 'reply cut half way'] as const)('%s: finds out it was saved, once', async fault => {
    const slot: IdempotencySlot = { current: null }
    faults = [fault]
    expect(await run(postOnce(slot, '/x', cash))).toBeNull()
    expect([saved.length, slot.current]).toEqual([1, null])
  })
  it.each(['request lost', '502 before saving'] as const)('%s: says it was not saved, and a retry saves once', async fault => {
    const slot: IdempotencySlot = { current: null }
    faults = [fault]
    expect(await run(postOnce(slot, '/x', cash))).toMatchObject({ status: 410 })
    expect(saved).toHaveLength(0)
    await run(postOnce(slot, '/x', upi))
    expect(saved).toEqual([JSON.stringify(upi)])
  })
  it('a request that arrives after we said "not saved" is refused', async () => {
    const slot: IdempotencySlot = { current: null }
    const key = idempotencyKeyFor(slot, cash)
    faults = ['request lost']
    await run(postOnce(slot, '/x', cash))
    const late = await fetch('/x', { body: JSON.stringify(cash), headers: { 'Idempotency-Key': key } })
    expect([late.status, saved.length]).toEqual([409, 0])
  })
  it('nobody can say: admits it, and the same details again are not saved twice', async () => {
    const slot: IdempotencySlot = { current: null }
    faults = ['reply lost', ...Array<Fault>(4).fill('request lost')]
    expect(await run(postOnce(slot, '/x', cash))).toMatchObject({ code: 'OUTCOME_UNKNOWN' })
    expect(await run(postOnce(slot, '/x', cash))).toBeNull()
    expect(saved).toHaveLength(1)
  })
  it('nobody can say, then CASH becomes UPI: asks first and does not record it twice', async () => {
    const slot: IdempotencySlot = { current: null }
    faults = ['reply lost', ...Array<Fault>(4).fill('request lost')]
    await run(postOnce(slot, '/x', cash))
    expect(await run(postOnce(slot, '/x', upi))).toMatchObject({ code: 'EARLIER_SAVED' })
    expect(saved).toEqual([JSON.stringify(cash)])
    await run(postOnce(slot, '/x', upi)) // the owner looked and wants both
    expect(saved).toHaveLength(2)
  })
  it('still no answer about the first try: the changed one waits, however often it is tapped', async () => {
    const slot: IdempotencySlot = { current: null }
    faults = ['reply lost', ...Array<Fault>(12).fill('request lost')]
    await run(postOnce(slot, '/x', cash))
    for (const mode of ['upi', 'card']) expect(await run(postOnce(slot, '/x', { ...cash, mode }))).toMatchObject({ code: 'OUTCOME_UNKNOWN' })
    expect(await run(postOnce(slot, '/x', upi))).toMatchObject({ code: 'EARLIER_SAVED' })
    expect(saved).toHaveLength(1)
  })
  it('signed out while retrying: the first try is still asked about', async () => {
    const slot: IdempotencySlot = { current: null }
    faults = ['reply lost', ...Array<Fault>(4).fill('request lost'), 'signed out']
    await run(postOnce(slot, '/x', cash))
    expect(await run(postOnce(slot, '/x', cash))).toMatchObject({ status: 401 })
    expect(await run(postOnce(slot, '/x', upi))).toMatchObject({ code: 'EARLIER_SAVED' })
    expect(saved).toHaveLength(1)
  })
  it('a form opened afresh asks about an unanswered try even with equal details', async () => {
    const slot: IdempotencySlot = { current: null }
    faults = ['reply lost', ...Array<Fault>(4).fill('request lost')]
    await run(postOnce(slot, '/x', cash))
    newSubmission(slot)
    expect(await run(postOnce(slot, '/x', cash))).toMatchObject({ code: 'EARLIER_SAVED' })
    expect(saved).toHaveLength(1)
  })
  it('a clear refusal is passed on without asking', async () => {
    faults = ['refused']
    expect((await run(postSettled({ current: null }, '/x', cash)) as Response).status).toBe(500)
    expect(asked).toBe(0)
  })
  it('without a connection nothing is sent and the phone does not wait', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    expect(await run(postOnce({ current: null }, '/x', cash))).toMatchObject({ code: 'NETWORK_ERROR' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
