import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/cache', () => ({ deleteCache: async () => {} }))
import { collectDue } from '@/lib/dues/collectDue'

const log = { error: vi.fn() }
beforeEach(() => log.error.mockClear())
// pending is what the pre-check reads; rpcResult is what collect_due_payment returns.
function db(pending: number, rpcResult: { data?: unknown; error?: { message: string } | null } = {}) {
  const rpc = vi.fn(async (_fn: string, a: { p_amount: number }) => ({
    data: rpcResult.data ?? { collected: a.p_amount, newPending: pending - a.p_amount, paymentId: 'p' },
    error: rpcResult.error ?? null,
  }))
  const q: any = {
    select: () => q, eq: () => q,
    maybeSingle: async () => ({ data: { id: 'm', pending_amount: pending }, error: null }),
  }
  return { supabase: { from: () => q, rpc } as any, rpc }
}
const args = { gymId: 'g', memberId: 'm', paymentMode: 'cash' as const }

describe('collectDue', () => {
  it('refuses an amount above the pending balance without writing', async () => {
    const { supabase, rpc } = db(500)
    expect(await collectDue(supabase, { ...args, amount: 600 }, log)).toMatchObject({ ok: false, code: 'AMOUNT_EXCEEDS_DUE', pending: 500 })
    expect(rpc).not.toHaveBeenCalled()
  })
  it('refuses when nothing is due', async () => {
    const { supabase, rpc } = db(0)
    expect(await collectDue(supabase, { ...args, amount: 1 }, log)).toMatchObject({ ok: false, code: 'NOTHING_DUE' })
    expect(rpc).not.toHaveBeenCalled()
  })
  it('records the payment through collect_due_payment', async () => {
    const { supabase, rpc } = db(500)
    expect(await collectDue(supabase, { ...args, amount: 200 }, log)).toEqual({ ok: true, collected: 200, newPending: 300 })
    expect(rpc).toHaveBeenCalledWith('collect_due_payment', { p_member_id: 'm', p_payment_mode: 'cash', p_amount: 200 })
  })
  it('reports what was really collected when a race made the RPC cap the amount', async () => {
    const { supabase } = db(500, { data: { collected: 150, newPending: 0, paymentId: 'p' } })
    expect(await collectDue(supabase, { ...args, amount: 200 }, log)).toEqual({ ok: true, collected: 150, newPending: 0 })
  })
  it('maps RPC failures', async () => {
    expect(await collectDue(db(500, { error: { message: 'NOTHING_DUE' } }).supabase, { ...args, amount: 200 }, log)).toMatchObject({ ok: false, code: 'NOTHING_DUE' })
    expect(await collectDue(db(500, { error: { message: 'NOT_FOUND' } }).supabase, { ...args, amount: 200 }, log)).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    expect(await collectDue(db(500, { error: { message: 'boom' } }).supabase, { ...args, amount: 200 }, log)).toMatchObject({ ok: false, code: 'DATABASE_ERROR' })
    expect(log.error).toHaveBeenCalledTimes(1)
  })
})
