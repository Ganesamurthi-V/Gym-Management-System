import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

vi.mock('server-only', () => ({}))

import { READ_TOOLS } from '@/lib/mcp/tools/read'
import { escapeLike, parseMemberRef } from '@/lib/mcp/tools/read/shared'
import { periodRange } from '@/lib/mcp/tools/read/revenue'
import { makeCtx } from './helpers'

const tool = (name: string) => READ_TOOLS.find(t => t.name === name)!
const parse = (name: string, input: unknown) => z.object(tool(name).inputSchema).safeParse(input)

describe('input validation', () => {
  it.each([
    ['revenue_report', { period: 'forever' }],
    ['revenue_report', {}],
    ['list_expiring_memberships', { within_days: 0 }],
    ['list_expiring_memberships', { within_days: 61 }],
    ['list_expiring_memberships', { limit: 51 }],
    ['list_pending_dues', { limit: 51 }],
    ['search_members', { query: '' }],
    ['search_members', { query: 'x'.repeat(61) }],
    ['search_members', { query: 'a', status: 'gone' }],
    ['search_members', { query: 'a', limit: 26 }],
    ['get_member', {}],
    ['attendance_report', { date: '06-12-2026' }],
    ['attendance_report', { date: '2026-02-30' }],
    ['leaderboard', { board: 'year' }],
    ['leaderboard', { board: 'week', limit: 21 }],
  ])('%s rejects %j', (name, input) => {
    expect(parse(name, input).success).toBe(false)
  })

  it('applies defaults', () => {
    expect(parse('list_expiring_memberships', {}).data).toMatchObject({ within_days: 7, include_expired_last_days: 0, limit: 25 })
  })
})

describe('helpers', () => {
  it('escapes ilike wildcards', () => {
    expect(escapeLike('50%_a*\\')).toBe('50\\%\\_a\\*\\\\')
  })
  it('parses member refs', () => {
    expect(parseMemberRef('GF0012')).toEqual({ kind: 'number', n: 12 })
    expect(parseMemberRef('gf12')).toEqual({ kind: 'number', n: 12 })
    expect(parseMemberRef('123e4567-e89b-12d3-a456-426614174000')).toMatchObject({ kind: 'uuid' })
    expect(parseMemberRef('a,b)')).toBeNull()
  })
  it('computes IST period ranges', () => {
    expect(periodRange('last_month', '2026-01-15')).toEqual({ from: '2025-12-01', toExclusive: '2026-01-01' })
    expect(periodRange('this_month', '2026-02-10')).toEqual({ from: '2026-02-01', toExclusive: '2026-03-01' })
    expect(periodRange('last_30_days', '2026-12-30')).toEqual({ from: '2026-12-01', toExclusive: '2026-12-31' })
  })
})

describe('tools', () => {
  it('search_members filters by gym and escapes the term; output has no contact fields', async () => {
    const { ctx, calls } = makeCtx({
      members: { data: [{ member_number: 3, name: 'Ravi', pending_amount: 0, phone: '999', memberships: [{ plan: 'monthly', start_date: '2026-12-01', end_date: '2026-12-30', amount: 900 }] }], error: null },
    })
    const r = await tool('search_members').handler({ query: '50%,x', limit: 5 } as never, ctx)
    expect(r.ok).toBe(true)
    const f = calls[0].filters
    expect(f).toContainEqual(['eq', 'gym_id', 'gym-1'])
    expect(f).toContainEqual(['ilike', 'name', '%50\\%,x%'])
    expect(JSON.stringify(r)).not.toContain('999')
  })

  it('every tool turns a query error into QUERY_FAILED, never empty data', async () => {
    const err = { data: null, error: { message: 'relation "secret" does not exist' } }
    const inputs: Record<string, unknown> = {
      gym_summary: {}, revenue_report: { period: 'today' }, list_expiring_memberships: { within_days: 7, include_expired_last_days: 0, limit: 5 },
      list_pending_dues: { limit: 5 }, search_members: { query: 'a', limit: 5 }, get_member: { member: 'GF1' },
      attendance_report: {}, leaderboard: { board: 'week', limit: 5 },
    }
    for (const t of READ_TOOLS) {
      const { ctx, log } = makeCtx({ members: err, memberships: err, due_payments: err, inventory_sales: err, attendance: err, get_gym_dashboard: err, get_gym_leaderboard: err })
      const r = await t.handler(inputs[t.name] as never, ctx)
      expect(r, t.name).toMatchObject({ ok: false, code: 'QUERY_FAILED' })
      expect(JSON.stringify(r)).not.toContain('secret')
      expect(log.error).toHaveBeenCalled()
    }
  })

  it('list_pending_dues sorts by amount desc and totals the whole gym', async () => {
    const { ctx, calls } = makeCtx({
      members: [
        { data: [{ pending_amount: 700 }, { pending_amount: 300 }, { pending_amount: 100 }], error: null },
        { data: [{ member_number: 1, name: 'A', pending_amount: 700 }], error: null },
      ],
    })
    const r = await tool('list_pending_dues').handler({ limit: 1 } as never, ctx)
    expect(r).toMatchObject({ ok: true, data: { total_owed: { amount: 1100 }, members_owing: 3 } })
    expect(calls.every(c => c.filters.some(f => f[0] === 'eq' && f[1] === 'gym_id' && f[2] === 'gym-1'))).toBe(true)
    expect(calls[1].filters).toContainEqual(['order', 'pending_amount', { ascending: false }])
  })

  it('list_pending_dues pages past 1000 rows for the total and flags a capped total', async () => {
    const full = Array.from({ length: 1000 }, () => ({ pending_amount: 2 }))
    const { ctx, calls } = makeCtx({
      members: [
        { data: full, error: null },
        { data: [{ pending_amount: 5 }, { pending_amount: 5 }], error: null },
        { data: [{ member_number: 1, name: 'A', pending_amount: 5 }], error: null },
      ],
    })
    const r = await tool('list_pending_dues').handler({ limit: 1 } as never, ctx)
    expect(r).toMatchObject({ ok: true, data: { total_owed: { amount: 2010 }, members_owing: 1002 } })
    expect((r as any).data.partial).toBeUndefined()
    const ranges = calls.flatMap(c => c.filters.filter(f => f[0] === 'range'))
    expect(ranges).toEqual([['range', 0, 999], ['range', 1000, 1999]])

    const capped = makeCtx({ members: [{ data: full, error: null }] })
    const c = await tool('list_pending_dues').handler({ limit: 1 } as never, capped.ctx)
    expect(c).toMatchObject({ ok: true, data: { partial: true, members_owing: 20000 } })
  })

  it('list_pending_dues fails closed when a later page errors', async () => {
    const full = Array.from({ length: 1000 }, () => ({ pending_amount: 2 }))
    const { ctx } = makeCtx({ members: [{ data: full, error: null }, { data: null, error: { message: 'boom' } }] })
    expect(await tool('list_pending_dues').handler({ limit: 1 } as never, ctx)).toMatchObject({ ok: false, code: 'QUERY_FAILED' })
  })

  it('revenue_report adds memberships net of unpaid, dues and inventory, skipping imports', async () => {
    const { ctx } = makeCtx({
      memberships: { data: [
        { amount: 1000, admission_fee: 200, due_amount: 100, payment_mode: 'upi', created_at: '2026-12-02T05:00:00Z', start_date: '2026-12-02', member: { is_imported: false } },
        { amount: 5000, admission_fee: 0, due_amount: 0, payment_mode: 'cash', created_at: '2026-12-01T00:00:00Z', start_date: '2026-12-01', member: { is_imported: true } },
      ], error: null },
      due_payments: { data: [{ amount: 100, payment_mode: 'cash' }], error: null },
      inventory_sales: { data: [{ total_price: 50, payment_mode: 'card' }], error: null },
    })
    const r = await tool('revenue_report').handler({ period: 'this_month' } as never, ctx)
    expect(r).toMatchObject({ ok: true, data: { total: { amount: 1250 }, memberships: { amount: 1100 }, dues_collected: { amount: 100 }, inventory_sales: { amount: 50 } } })
  })

  it('revenue_report counts rows past the 1000-row page', async () => {
    const pages = <T>(row: T) => [
      { data: Array.from({ length: 1000 }, () => row), error: null },
      { data: [row], error: null },
    ]
    const { ctx, calls } = makeCtx({
      memberships: pages({ amount: 10, admission_fee: 0, due_amount: 0, payment_mode: 'upi', created_at: '2026-12-02T05:00:00Z', start_date: '2026-12-02', member: { is_imported: false } }),
      due_payments: pages({ amount: 1, payment_mode: 'cash' }),
      inventory_sales: pages({ total_price: 2, payment_mode: 'card' }),
    })
    const r = await tool('revenue_report').handler({ period: 'this_month' } as never, ctx)
    expect(r).toMatchObject({ ok: true, data: { memberships: { amount: 10010 }, dues_collected: { amount: 1001 }, inventory_sales: { amount: 2002 }, transactions: 3003 } })
    for (const c of calls) expect(c.filters).toContainEqual(['order', 'id'])
    expect(calls.map(c => c.filters.find(f => f[0] === 'range')?.slice(1))).toEqual(expect.arrayContaining([[0, 999], [1000, 1999]]))
  })

  it('get_member returns NOT_FOUND for another gym or unknown id', async () => {
    const { ctx } = makeCtx({ members: { data: [], error: null } })
    expect(await tool('get_member').handler({ member: 'GF0099' } as never, ctx)).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    expect(await tool('get_member').handler({ member: 'x;drop' } as never, ctx)).toMatchObject({ ok: false, code: 'INVALID_MEMBER' })
  })

  it('leaderboard passes board and limit only (gym comes from the token)', async () => {
    const { ctx, calls } = makeCtx({ get_gym_leaderboard: { data: [{ display_name: 'Akhil P.', rank: 1, value: 6, xp: 100, streak: 6, days_last_7: 6, days_last_30: 20, member_id: 'secret-uuid' }], error: null } })
    const r = await tool('leaderboard').handler({ board: 'week', limit: 3 } as never, ctx)
    expect(calls[0]).toMatchObject({ rpc: 'get_gym_leaderboard', args: { p_board: 'week', p_limit: 3 } })
    expect(JSON.stringify(r)).not.toContain('secret-uuid')
  })
})
