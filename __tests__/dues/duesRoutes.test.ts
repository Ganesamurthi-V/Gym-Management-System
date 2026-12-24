import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  deleteCache: vi.fn(async () => {}),
  claim: vi.fn(async () => null as Response | null),
  log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}))

// withAuth is bypassed: it is covered elsewhere. The context carries the server-resolved gym.
vi.mock('@/lib/api/withAuth', () => ({
  isValidUUID: (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
  withAuth: (_name: string, handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest) => handler(req, { supabase: { rpc: h.rpc }, gym: { id: 'gym-server' }, log: h.log }),
}))
vi.mock('@/lib/api/idempotency', () => ({ claimIdempotencyKey: () => h.claim(), settlesIdempotencyKey: (f: unknown) => f }))
vi.mock('@/lib/cache', () => ({ deleteCache: (...a: unknown[]) => (h.deleteCache as (...x: unknown[]) => unknown)(...a) }))

import { POST as collect } from '@/app/api/dues/collect/route'
import { POST as markPaid } from '@/app/api/dues/mark-paid/route'

const MEMBER = '3f2c1a9e-1111-4222-8333-444455556666'
const post = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  vi.clearAllMocks()
  h.claim.mockResolvedValue(null)
})

describe('POST /api/dues/collect', () => {
  it('calls the RPC once and returns the existing response shape', async () => {
    h.rpc.mockResolvedValue({ data: { collected: 300, newPending: 200, paymentId: 'p1' }, error: null })
    const res = await collect(post('/api/dues/collect', { member_id: MEMBER, amount: 300, payment_mode: 'upi' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, data: { collected: 300, new_pending: 200 } })
    expect(h.rpc).toHaveBeenCalledTimes(1)
    expect(h.rpc).toHaveBeenCalledWith('collect_due_payment', { p_member_id: MEMBER, p_payment_mode: 'upi', p_amount: 300 })
  })

  it('ignores a client-supplied gym_id: the RPC is never given one', async () => {
    h.rpc.mockResolvedValue({ data: { collected: 1, newPending: 0, paymentId: 'p1' }, error: null })
    await collect(post('/api/dues/collect', { member_id: MEMBER, amount: 1, payment_mode: 'cash', gym_id: 'other-gym' }))
    const args = h.rpc.mock.calls[0][1]
    expect(Object.keys(args).sort()).toEqual(['p_amount', 'p_member_id', 'p_payment_mode'])
    expect(JSON.stringify(args)).not.toContain('other-gym')
  })

  it.each([
    ['NOT_FOUND', 403, 'FORBIDDEN'],
    ['NOTHING_DUE', 409, 'NOTHING_DUE'],
    ['INVALID_AMOUNT', 400, 'BAD_REQUEST'],
    ['something else', 500, 'DATABASE_ERROR'],
  ])('maps the RPC error %s to %i %s', async (message, status, code) => {
    h.rpc.mockResolvedValue({ data: null, error: { message } })
    const res = await collect(post('/api/dues/collect', { member_id: MEMBER, amount: 50, payment_mode: 'cash' }))
    expect(res.status).toBe(status)
    expect((await res.json()).error.code).toBe(code)
  })

  it('rejects fractional amounts before touching the database', async () => {
    const res = await collect(post('/api/dues/collect', { member_id: MEMBER, amount: 10.5, payment_mode: 'cash' }))
    expect(res.status).toBe(400)
    expect(h.rpc).not.toHaveBeenCalled()
  })
})

describe('POST /api/dues/mark-paid', () => {
  it('collects everything pending: NULL amount, cash, via the same RPC', async () => {
    h.rpc.mockResolvedValue({ data: { collected: 700, newPending: 0, paymentId: 'p1' }, error: null })
    const res = await markPaid(post('/api/dues/mark-paid', { member_id: MEMBER, gym_id: 'other-gym' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, data: { member_id: MEMBER } })
    expect(h.rpc).toHaveBeenCalledTimes(1)
    expect(h.rpc).toHaveBeenCalledWith('collect_due_payment', { p_member_id: MEMBER, p_payment_mode: 'cash', p_amount: null })
  })

  it('is a successful no-op when nothing is pending (the RPC writes no ledger row)', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'NOTHING_DUE' } })
    const res = await markPaid(post('/api/dues/mark-paid', { member_id: MEMBER }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, data: { member_id: MEMBER } })
    expect(h.log.error).not.toHaveBeenCalled()
  })

  it('refuses a member outside the caller gym and surfaces real failures', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'NOT_FOUND' } })
    expect((await markPaid(post('/api/dues/mark-paid', { member_id: MEMBER }))).status).toBe(403)
    h.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    expect((await markPaid(post('/api/dues/mark-paid', { member_id: MEMBER }))).status).toBe(500)
  })
})
