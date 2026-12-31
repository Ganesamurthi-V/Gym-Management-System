import { beforeEach, describe, expect, it, vi } from 'vitest'

// The log stopped at 1,000 visits without saying so: a busy gym saw about 3 days of "7 Days".

type Row = { id: string }
const db = vi.hoisted(() => ({ rows: [] as { id: string }[], failFrom: Infinity, orders: [] as string[] }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => {
      let from = 0
      let to = Infinity
      const q: Record<string, unknown> = {
        // Like PostgREST: never more than 1,000 rows per request, whatever was asked for.
        then: (resolve: (v: unknown) => void) => resolve(
          from >= db.failFrom
            ? { data: null, error: { message: 'boom attendance' } }
            : { data: db.rows.slice(from, Math.min(to + 1, from + 1000)), error: null },
        ),
        single: async () => ({
          data: table === 'gyms' ? { id: 'g1', is_active: true, subscription_status: 'active', plan_type: 'monthly', trial_ends_at: null, subscription_ends_at: '2099-01-01T00:00:00Z' } : null,
          error: null,
        }),
      }
      for (const k of ['select', 'eq', 'gte', 'lte']) q[k] = () => q
      q.order = (column: string) => { db.orders.push(column); return q }
      q.limit = (n: number) => { to = n - 1; return q }
      q.range = (a: number, b: number) => { from = a; to = b; return q }
      return q
    },
  }),
}))
vi.mock('@/lib/logger', () => {
  const l = { info: () => {}, error: () => {}, start: () => {}, end: () => {}, summary: () => {} }
  return { apiLogger: () => l }
})

import { fetchAttendanceLogsAction } from '@/app/owner/members/attendance/actions'

const visits = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({ id: `v${i}` }))
const read = () => fetchAttendanceLogsAction('g1', '2026-12-24', null, 'all')

beforeEach(() => { db.failFrom = Infinity; db.orders = [] })

describe('attendance log of a big gym', () => {
  it('returns a whole 2,500-visit week, newest first', async () => {
    db.rows = visits(2500)
    const res = await read()
    expect(res.data).toEqual(db.rows)
    expect(res.cut).toBe(false)
    expect(db.orders.slice(0, 3)).toEqual(['date', 'created_at', 'id'])
  })

  it('stops at 5,000 visits and says so', async () => {
    db.rows = visits(6000)
    const res = await read()
    expect(res.data).toEqual(db.rows.slice(0, 5000))
    expect(res.cut).toBe(true)
  })

  it('does not call exactly 5,000 visits cut', async () => {
    db.rows = visits(5000)
    const res = await read()
    expect(res.data).toHaveLength(5000)
    expect(res.cut).toBe(false)
  })

  it('lists a visit once when a check-in during paging shifted the rows', async () => {
    db.rows = visits(1500)
    db.rows.splice(1000, 0, db.rows[999])
    const res = await read()
    expect(res.data).toEqual(visits(1500))
  })

  it('is an error, not a short list, when a later page fails', async () => {
    db.rows = visits(2500)
    db.failFrom = 1000
    expect(await read()).toEqual({ success: false, error: 'Failed to fetch logs' })
  })
})
