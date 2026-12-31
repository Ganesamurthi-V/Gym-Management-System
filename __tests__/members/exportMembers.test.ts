import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Answers like PostgREST: never more than 1000 rows per request. */
const db = vi.hoisted(() => ({ members: [] as Record<string, unknown>[], orders: [] as unknown[] }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
    from: (table: string) => {
      let from = 0
      let to = 999
      const q: Record<string, unknown> = {
        single: async () => ({
          data: { id: 'g', is_active: true, subscription_status: 'active', plan_type: 'monthly', trial_ends_at: null, subscription_ends_at: '2099-01-01T00:00:00Z' },
          error: null,
        }),
        then: (resolve: (v: unknown) => void) =>
          resolve({ data: db.members.slice(from, Math.min(to + 1, from + 1000)), error: null }),
      }
      q.select = q.eq = () => q
      q.order = (column: string) => { if (table === 'members') db.orders.push(column); return q }
      q.range = (a: number, b: number) => { from = a; to = b; return q }
      return q
    },
  }),
}))

import { exportMembersToExcelAction } from '@/app/owner/members/actions'

const member = (i: number, start: string | null) => ({
  id: `m${i}`, name: `M ${i}`, phone: '9999999999', created_at: null,
  memberships: start ? [{ plan: 'monthly', start_date: start, end_date: start, created_at: start }] : [],
})
const count = async (from: string, to: string) => (await exportMembersToExcelAction('g', 'all', from, to)).count

beforeEach(() => { db.orders = [] })

describe('members export', () => {
  it('exports every member of a large gym, in a stable order', { timeout: 30000 }, async () => {
    db.members = Array.from({ length: 2500 }, (_, i) => member(i, '2026-01-01'))
    expect(await count('', '')).toBe(2500)
    expect(db.orders.slice(0, 2)).toEqual(['created_at', 'id'])
  })

  it('applies each joined date on its own, inclusive', async () => {
    db.members = [member(1, '2026-01-10'), member(2, '2026-02-10'), member(3, '2026-03-10'), member(4, null)]
    expect(await count('', '')).toBe(4)
    expect(await count('2026-02-10', '')).toBe(2)
    expect(await count('', '2026-02-10')).toBe(2)
    expect(await count('2026-02-10', '2026-02-10')).toBe(1)
  })
})
