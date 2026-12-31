import { describe, expect, it, vi } from 'vitest'
import { readAllMembers, toMemberRow, toMemberRows, type MemberQueryRow } from '@/app/owner/members/memberList'

type Membership = NonNullable<MemberQueryRow['memberships']>[number]

const membership = (over: Partial<Membership> = {}): Membership => ({
  plan: 'monthly', category: 'both', start_date: '2099-01-01', end_date: '2099-02-01', amount: 1500,
  created_at: '2099-01-01T00:00:00Z', ...over,
})
const member = (id: string, over: Partial<MemberQueryRow> = {}): MemberQueryRow => ({
  id, member_number: 1, name: id, phone: '9876543210', gender: 'male', age: 30, pending_amount: 0,
  created_at: '2026-03-04T10:00:00Z', memberships: [], ...over,
})

describe('toMemberRow', () => {
  it('takes the latest by created_at and joins on the earliest start date', () => {
    const row = toMemberRow(member('a', {
      memberships: [
        membership({ start_date: '2098-01-01', end_date: '2098-02-01', created_at: '2098-05-01' }),
        membership({ start_date: '2099-01-01', amount: 900, created_at: '2099-05-01' }),
        membership({ start_date: '2097-06-01', created_at: '2097-06-01' }),
      ],
    }))
    expect(row.latest_membership).toEqual({
      plan: 'monthly', category: 'both', start_date: '2099-01-01', end_date: '2099-02-01', amount: 900,
    })
    expect(row.join_date).toBe('2097-06-01')
    expect(row.status).toBe('active')
    expect(row.days_remaining).toBeGreaterThan(0)
    expect(row).not.toHaveProperty('memberships')
  })

  it('is expired with no membership and joins on the day the member was added', () => {
    for (const memberships of [[], null]) {
      expect(toMemberRow(member('a', { memberships }))).toMatchObject({
        latest_membership: null, status: 'expired', days_remaining: -999, join_date: '2026-03-04',
      })
    }
  })

  it('falls back to created_at when the start date is empty', () => {
    expect(toMemberRow(member('a', { memberships: [membership({ start_date: '' })] })).join_date).toBe('2026-03-04')
  })

  it('sorts expiring, active, expired, then by name', () => {
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
    const rows = toMemberRows([
      member('z-expired'),
      member('b-active', { memberships: [membership()] }),
      member('a-active', { memberships: [membership()] }),
      member('y-expiring', { memberships: [membership({ end_date: soon })] }),
    ])
    expect(rows.map((r) => r.id)).toEqual(['y-expiring', 'a-active', 'b-active', 'z-expired'])
  })
})

describe('readAllMembers', () => {
  const table = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}` }))
  const fetcher = (rows: { id: string }[]) =>
    vi.fn(async (from: number, to: number, withCount: boolean) => ({
      data: rows.slice(from, to + 1), count: withCount ? rows.length : null, error: null,
    }))

  it.each([[0, 1], [1, 1], [1000, 1], [1001, 2], [2500, 3], [12_000, 12]])(
    'reads %i members exactly once in %i requests', async (n, requests) => {
      const page = fetcher(table(n))
      const res = await readAllMembers(page)
      expect(res.rows.map((r) => r.id)).toEqual(table(n).map((r) => r.id))
      expect(res.count).toBe(n)
      expect(page).toHaveBeenCalledTimes(requests)
      // Only the first request pays for the exact count.
      expect(page.mock.calls.filter((c) => c[2])).toHaveLength(1)
    })

  it('asks for the later pages five at a time', async () => {
    let running = 0
    let most = 0
    const rows = table(12_000)
    await readAllMembers(async (from, to) => {
      most = Math.max(most, ++running)
      await new Promise((r) => setTimeout(r, 1))
      running--
      return { data: rows.slice(from, to + 1), count: rows.length, error: null }
    })
    expect(most).toBe(5)
  })

  it('throws when the first or a later page fails', async () => {
    for (const bad of [0, 2000]) {
      const rows = table(2500)
      await expect(readAllMembers(async (from, to) => from === bad
        ? { data: null, count: null, error: { message: 'boom' } }
        : { data: rows.slice(from, to + 1), count: rows.length, error: null },
      )).rejects.toMatchObject({ message: 'boom' })
    }
  })

  it('lists an id once when an insert shifts the pages', async () => {
    const rows = table(1500)
    const res = await readAllMembers(async (from, to) => {
      const data = rows.slice(from, to + 1)
      const count = rows.length
      if (from === 0) rows.unshift({ id: 'new' })
      return { data, count, error: null }
    })
    expect(res.rows).toHaveLength(1500)
    expect(new Set(res.rows.map((r) => r.id)).size).toBe(1500)
  })
})
