import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/cache', () => ({ deleteCache: async () => {} }))
import { collectDue } from '@/lib/dues/collectDue'

const log = { error: vi.fn() }
beforeEach(() => log.error.mockClear())
function db(pending: number, ledgerError: unknown = null, restoreRows: unknown[] = [{ id: 'm' }]) {
  const updates: unknown[] = []
  const eqs: Array<[string, unknown]> = []
  let updateCount = 0
  const supabase = {
    from: (t: string) => {
      if (t === 'due_payments') return { insert: async () => ({ error: ledgerError }) }
      const q: any = {
        select: () => q, eq: (c: string, v: unknown) => { eqs.push([c, v]); return q },
        maybeSingle: async () => ({ data: { id: 'm', pending_amount: pending }, error: null }),
        update: (p: unknown) => { updates.push(p); updateCount++; return q },
        then: (res: any) => res({ data: updateCount >= 2 ? restoreRows : [{ id: 'm' }], error: null }),
      }
      return q
    },
  }
  return { supabase: supabase as any, updates, eqs }
}
const args = { gymId: 'g', memberId: 'm', paymentMode: 'cash' as const }

describe('collectDue', () => {
  it('refuses an amount above the pending balance without writing', async () => {
    const { supabase, updates } = db(500)
    expect(await collectDue(supabase, { ...args, amount: 600 }, log)).toMatchObject({ ok: false, code: 'AMOUNT_EXCEEDS_DUE', pending: 500 })
    expect(updates).toEqual([])
  })
  it('refuses when nothing is due', async () => {
    expect(await collectDue(db(0).supabase, { ...args, amount: 1 }, log)).toMatchObject({ ok: false, code: 'NOTHING_DUE' })
  })
  it('lowers the balance and records the payment', async () => {
    const { supabase, updates } = db(500)
    expect(await collectDue(supabase, { ...args, amount: 200 }, log)).toEqual({ ok: true, collected: 200, newPending: 300 })
    expect(updates).toEqual([{ pending_amount: 300 }])
  })
  it('restores the balance if the ledger insert fails', async () => {
    const { supabase, updates } = db(500, { message: 'x' })
    expect(await collectDue(supabase, { ...args, amount: 200 }, log)).toMatchObject({ ok: false, code: 'DATABASE_ERROR' })
    expect(updates).toEqual([{ pending_amount: 300 }, { pending_amount: 500 }])
  })
  it('restores only if the balance is still the one we wrote, and logs when it is not', async () => {
    const ok = db(500, { message: 'x' })
    await collectDue(ok.supabase, { ...args, amount: 200 }, log)
    expect(ok.eqs.filter(([c]) => c === 'pending_amount')).toEqual([['pending_amount', 500], ['pending_amount', 300]])
    expect(log.error).toHaveBeenCalledTimes(1)

    log.error.mockClear()
    const raced = db(500, { message: 'x' }, [])
    expect(await collectDue(raced.supabase, { ...args, amount: 200 }, log)).toMatchObject({ ok: false, code: 'DATABASE_ERROR' })
    expect(log.error).toHaveBeenCalledTimes(2)
    expect(log.error).toHaveBeenLastCalledWith(expect.stringContaining('could not restore'), expect.anything())
  })
})
