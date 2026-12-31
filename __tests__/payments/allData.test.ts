import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as utils from '@/lib/utils'
import * as fetchAll from '@/lib/supabase/fetch-all'
import * as importMembership from '@/lib/payments/import-membership'
import * as paymentsRows from '@/lib/payments/rows'
import { loadPage } from '../owner/loadPage'

type Row = Record<string, unknown>

/** Like PostgREST: filters, orders, and never returns more than 1,000 rows per request. */
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  fail: (_table: string, _from: number) => false as boolean,
  requests: 0,
  active: 0,
  peak: 0,
}))

const createClient = vi.hoisted(() => async () => ({
  auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
  from: (table: string) => {
    const filters: ((r: Row) => boolean)[] = []
    const orders: [string, boolean][] = []
    let window: [number, number] = [0, 999]
    let limit = 1000
    const get = (r: Row, path: string) => path.split('.').reduce<any>((v, k) => v?.[k], r)
    const q: any = {
      select: () => q,
      eq: (c: string, v: unknown) => { if (c.includes('.')) filters.push(r => get(r, c) === v); return q },
      gt: (c: string, v: any) => { filters.push(r => get(r, c) > v); return q },
      gte: (c: string, v: any) => { filters.push(r => Date.parse(get(r, c)) >= Date.parse(v)); return q },
      lt: (c: string, v: any) => { filters.push(r => Date.parse(get(r, c)) < Date.parse(v)); return q },
      in: (c: string, v: unknown[]) => { filters.push(r => v.includes(get(r, c))); return q },
      order: (c: string, o?: { ascending?: boolean }) => { orders.push([c, o?.ascending !== false]); return q },
      limit: (n: number) => { limit = n; return q },
      range: (from: number, to: number) => { window = [from, to]; return q },
      single: async () => ({ data: { id: 'g', is_active: true, subscription_status: 'active', plan_type: 'monthly', trial_ends_at: null, subscription_ends_at: '2099-01-01T00:00:00Z' }, error: null }),
      then: (resolve: any, reject: any) => {
        db.requests++
        db.peak = Math.max(db.peak, ++db.active)
        const result = db.fail(table, window[0])
          ? { data: null, error: { message: `boom ${table}` } }
          : {
              data: (db.tables[table] ?? [])
                .filter(r => filters.every(f => f(r)))
                .sort((a, b) => {
                  for (const [c, asc] of orders) {
                    const x = get(a, c) as any, y = get(b, c) as any
                    if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1)
                  }
                  return 0
                })
                .slice(window[0], window[0] + Math.min(window[1] - window[0] + 1, limit, 1000)),
              error: null,
            }
        return new Promise(r => setTimeout(r, 0)).then(() => { db.active--; return result }).then(resolve, reject)
      },
    }
    return q
  },
}))

vi.mock('@/lib/supabase/server', () => ({ createClient }))
vi.mock('@/lib/cache', () => ({ cacheWrapper: async (_k: string, _t: number, fn: () => unknown) => fn() }))
vi.mock('@/lib/logger', () => ({ logger: { error: () => {} } }))

const PaymentsPage = loadPage<() => Promise<{ props: any }>>('app/owner/payments/page.tsx', {
  '@/lib/supabase/server': { createClient },
  '@/lib/supabase/fetch-all': fetchAll,
  '@/lib/owner/access': { requireOwnerAccess: async () => ({ gym: { id: 'g' } }) },
  '@/lib/utils': utils,
  '@/lib/payments/rows': paymentsRows,
  '@/lib/payments/import-membership': importMembership,
  './PaymentsClient': { PaymentsClient: 'PaymentsClient' },
  '@/lib/perf': { startPageTimer: () => () => {}, timed: (_n: string, fn: () => unknown) => fn() },
})

const id = (p: string, i: number) => `${p}${String(i).padStart(5, '0')}`
const membership = (i: number, over: Row = {}) => ({
  id: id('ms', i), member_id: id('m', i), amount: 100, created_at: '2025-03-01T10:00:00.123Z', start_date: '2025-03-01',
  member: { is_imported: false }, ...over,
})
/** What the Excel import writes: created_at is midnight UTC of start_date. */
const imported = (i: number) => membership(i, { created_at: '2025-03-01T00:00:00Z', member: { is_imported: true } })
const recent = new Date().toISOString()

beforeEach(() => {
  db.tables = {}
  db.fail = () => false
  db.requests = db.active = db.peak = 0
})

describe('the window the page loads', () => {
  const start = paymentsRows.paymentsWindowStart
  it('1st of a month that starts mid-week: from the Monday before, minus a day', () => {
    // 1 Apr 2026 is a Wednesday; its week starts on 30 Mar.
    expect(start('2026-04-01')).toBe('2026-03-28T18:30:00.000Z')
  })
  it('a Monday on the 1st', () => {
    // 1 Jun 2026 is a Monday: both starts are that day, less one.
    expect(start('2026-06-01')).toBe('2026-05-30T18:30:00.000Z')
  })
  it('mid month starts at the 1st; a Sunday belongs to the week before it', () => {
    expect(start('2026-06-21')).toBe('2026-05-30T18:30:00.000Z')
    expect(start('2026-03-01')).toBe('2026-02-21T18:30:00.000Z')
  })
  it('around midnight India time', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-30T18:29:00Z'))
    expect(start(utils.todayIST())).toBe('2026-08-30T18:30:00.000Z')
    vi.setSystemTime(new Date('2026-09-30T18:31:00Z'))
    // 1 Oct 2026 in India, a Thursday: week starts 28 Sep.
    expect(start(utils.todayIST())).toBe('2026-09-26T18:30:00.000Z')
    vi.useRealTimers()
  })
  it('January reaches back into December', () => {
    // 1 Jan 2027 is a Friday.
    expect(start('2027-01-01')).toBe('2026-12-26T18:30:00.000Z')
  })
})

describe('renewal labels', () => {
  it('marks every plan but the first of a member, and all of a member with an earlier one elsewhere', () => {
    const rows = [
      { member_id: 'a', created_at: '2026-02-01' }, { member_id: 'a', created_at: '2026-01-01' },
      { member_id: 'b', created_at: '2026-02-01' },
    ]
    expect(paymentsRows.markRenewals(rows).map(r => r.is_renewal)).toEqual([true, false, false])
    expect(paymentsRows.markRenewals(rows, new Set(['b'])).map(r => r.is_renewal)).toEqual([true, false, true])
  })
})

describe('all time', () => {
  const load = async () => (await import('@/app/owner/payments/actions')).getAllTimePayments('g')
  const fill = () => {
    db.tables.memberships = Array.from({ length: 2500 }, (_, i) => membership(i, i === 2499 ? { member_id: 'm00000', created_at: '2026-01-01T10:00:00Z' } : {}))
    db.tables.inventory_sales = Array.from({ length: 2500 }, (_, i) => ({ id: id('s', i), sold_at: '2025-03-01T10:00:00Z' }))
    db.tables.due_payments = Array.from({ length: 2500 }, (_, i) => ({ id: id('d', i), created_at: '2025-03-01T10:00:00Z' }))
  }

  it('returns all 2,500 of each, labelled', async () => {
    fill()
    const data = await load()
    expect([data.payments.length, data.productSales.length, data.duePayments.length]).toEqual([2500, 2500, 2500])
    expect(data.payments.filter((p: any) => p.is_renewal).map((p: any) => p.id)).toEqual([id('ms', 2499)])
  })

  it.each(['memberships', 'inventory_sales', 'due_payments'])('a failed second page of %s throws, not a short total', async table => {
    fill()
    db.fail = (t, from) => t === table && from === 1000
    await expect(load()).rejects.toThrow('Could not load payments')
  })
})

describe('the page', () => {
  it('loads a complete window and all pending dues, highest first', async () => {
    db.tables.memberships = Array.from({ length: 2500 }, (_, i) => membership(i, { created_at: recent }))
    db.tables.inventory_sales = Array.from({ length: 1200 }, (_, i) => ({ id: id('s', i), sold_at: recent }))
    db.tables.due_payments = Array.from({ length: 1200 }, (_, i) => ({ id: id('d', i), created_at: recent }))
    db.tables.members = Array.from({ length: 2500 }, (_, i) => ({ id: id('m', i), pending_amount: i + 1, created_at: '2025-01-01' }))
    const { props } = await PaymentsPage()
    expect([props.payments.length, props.productSales.length, props.duePayments.length, props.pendingMembers.length]).toEqual([2500, 1200, 1200, 2500])
    expect(props.pendingMembers[0].pending_amount).toBe(2500)
    expect(props.pendingMembers[2499].pending_amount).toBe(1)
    // 25 lookup requests of 100 ids, never more than 5 at once.
    expect(db.peak).toBeLessThanOrEqual(5)
  })

  it('a gym with nothing at all has nothing older', async () => {
    const { props } = await PaymentsPage()
    expect([props.hasOlderPayments, props.hasOlderImports]).toEqual([false, false])
  })

  it('does not ask about older payments when the window has one', async () => {
    db.tables.inventory_sales = [{ id: 's', sold_at: recent }]
    await PaymentsPage()
    expect(db.requests).toBe(4)
  })

  it.each([
    ['sale', 'inventory_sales', { id: 's', sold_at: '2025-03-01T10:00:00Z' }],
    ['due payment', 'due_payments', { id: 'd', created_at: '2025-03-01T10:00:00Z' }],
    ['membership', 'memberships', membership(1)],
  ])('finds an older %s', async (_n, table, row) => {
    db.tables[table] = [row]
    const { props } = await PaymentsPage()
    expect(props.hasOlderPayments).toBe(true)
  })

  it('only import records: nothing was ever paid, but there are imported members', async () => {
    db.tables.memberships = Array.from({ length: 2500 }, (_, i) => imported(i))
    const { props } = await PaymentsPage()
    expect([props.hasOlderPayments, props.hasOlderImports]).toEqual([false, true])
  })

  it('finds a renewal by an imported member behind 2,500 import records', async () => {
    db.tables.memberships = [
      ...Array.from({ length: 2500 }, (_, i) => imported(i)),
      membership(9999, { created_at: '2024-01-01T10:00:00.5Z', member: { is_imported: true } }),
    ]
    const { props } = await PaymentsPage()
    expect(props.hasOlderPayments).toBe(true)
  })

  it('a failed look for older payments is an error', async () => {
    db.fail = t => t === 'due_payments' && db.requests > 4
    await expect(PaymentsPage()).rejects.toThrow('boom due_payments')
  })
})
