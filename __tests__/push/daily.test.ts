import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
const publish = vi.fn(async (_job: unknown) => {})
vi.mock('@/lib/push/publish', () => ({ publishPushJob: (j: unknown) => publish(j) }))
const history = vi.fn()
vi.mock('@/lib/push/cap', async () => {
  const actual = await vi.importActual<typeof import('@/lib/push/cap')>('@/lib/push/cap')
  return { ...actual, readPushHistory: (...a: unknown[]) => history(...a) }
})

import { runPushSlot } from '@/lib/push/daily'

type Row = Record<string, unknown>
function fakeDb(tables: Record<string, Row[]>, atRisk: string[] = [], rpcError: string | null = null) {
  return {
    rpc: async () => ({ data: atRisk.map(member_id => ({ member_id })), error: rpcError ? { message: rpcError } : null }),
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = []
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return q },
        in: (c: string, v: unknown[]) => { filters.push(r => v.includes(r[c])); return q },
        gte: (c: string, v: string) => { filters.push(r => String(r[c]) >= v); return q },
        order: () => q,
        range: async (from: number, to: number) => ({
          data: (tables[table] ?? []).filter(r => filters.every(f => f(r))).slice(from, to + 1), error: null,
        }),
      }
      return q
    },
  } as never
}

// 2026-11-03 is a Tuesday. 08:00 IST = 02:30 UTC.
const NOW = new Date('2026-11-03T02:30:00Z')
const EVENING = new Date('2026-11-03T14:30:00Z')
const G = 'g1'
const mk = (n: number) => `m${n}`
const subs = (ids: string[]) => ids.map((m, i) => ({ id: `s${i}`, gym_id: G, member_id: m }))
const member = (id: string, extra: Row = {}) => ({ id, gym_id: G, show_on_leaderboard: true, ...extra })
const ship = (id: string, end: string) => ({ id: `ms-${id}`, gym_id: G, member_id: id, end_date: end })
const tables = (ids: string[], ends: Record<string, string>, extra: Record<string, Row[]> = {}) => ({
  member_push_subscriptions: subs(ids),
  members: ids.map(i => member(i)),
  memberships: ids.map(i => ship(i, ends[i] ?? '2099-01-01')),
  attendance: [], member_body_profile: [], member_body_logs: [], ...extra,
})
const jobs = () => publish.mock.calls.map(c => c[0] as { kind: string; ref: string; memberIds: string[] })

beforeEach(() => {
  publish.mockClear()
  history.mockReset()
  history.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map(i => [i, { today: 0, week: 0 }])))
})

describe('runPushSlot', () => {
  it('groups members with the same text into a single job', async () => {
    const ids = [mk(1), mk(2), mk(3)]
    const r = await runPushSlot('morning', NOW, { db: fakeDb(tables(ids, {})) })
    expect(r).toEqual({ considered: 3, queued: 3 })
    expect(publish).toHaveBeenCalledTimes(1)
    expect(publish.mock.calls[0][0]).toMatchObject({ gymId: G, kind: 'motivation', ref: '2026-11-03-morning', memberIds: ids, url: '/m/home' })
  })

  it('only active memberships, and the latest end date counts', async () => {
    const t = tables([mk(1), mk(2), mk(3)], { [mk(1)]: '2026-11-02', [mk(2)]: '2026-11-06' })
    t.memberships.push({ ...ship(mk(3), '2026-01-01'), id: 'old' })
    expect(await runPushSlot('morning', NOW, { db: fakeDb(t) })).toEqual({ considered: 2, queued: 2 })
    expect(jobs().find(j => j.kind === 'expiring')?.memberIds).toEqual([mk(2)])
    expect(jobs().find(j => j.kind === 'motivation')?.memberIds).toEqual([mk(3)])
  })

  it('a gym with leaderboards off gets motivation in the leaderboard slot', async () => {
    const t = tables([mk(1)], {}, { gym_gamification_settings: [{ gym_id: G, leaderboards_enabled: false }] })
    await runPushSlot('leaderboard', new Date('2026-11-03T11:30:00Z'), { db: fakeDb(t) })
    expect(jobs().map(j => j.kind)).toEqual(['motivation'])
  })

  it('does not skip members who opened the app today', async () => {
    const t = tables([mk(1)], {})
    t.members = [member(mk(1), { last_portal_login: '2026-11-03T01:00:00Z' })]
    expect((await runPushSlot('morning', NOW, { db: fakeDb(t) })).queued).toBe(1)
  })

  it('reads the leaderboard opt-out', async () => {
    const t = tables([mk(1), mk(2)], {})
    t.members = [member(mk(1)), member(mk(2), { show_on_leaderboard: false })]
    await runPushSlot('leaderboard', new Date('2026-11-03T11:30:00Z'), { db: fakeDb(t) })
    expect(jobs().find(j => j.kind === 'leaderboard')?.memberIds).toEqual([mk(1)])
    expect(jobs().find(j => j.kind === 'motivation')?.memberIds).toEqual([mk(2)])
  })

  it('evening uses the streak-at-risk function', async () => {
    await runPushSlot('evening', EVENING, { db: fakeDb(tables([mk(1), mk(2)], {}), [mk(2)]) })
    expect(jobs().find(j => j.kind === 'streak_risk')?.memberIds).toEqual([mk(2)])
    expect(jobs().find(j => j.kind === 'motivation')?.memberIds).toEqual([mk(1)])
  })

  it('a streak function error skips the gym', async () => {
    expect(await runPushSlot('evening', EVENING, { db: fakeDb(tables([mk(1)], {}), [], 'boom') })).toEqual({ considered: 0, queued: 0 })
    expect(publish).not.toHaveBeenCalled()
  })

  it('a member who already hit the daily cap gets nothing', async () => {
    history.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map(i => [i, { today: 5, week: 5 }])))
    expect(await runPushSlot('morning', NOW, { db: fakeDb(tables([mk(1)], {})) })).toEqual({ considered: 1, queued: 0 })
    expect(publish).not.toHaveBeenCalled()
  })

  it('null history (no Redis) publishes nothing', async () => {
    history.mockResolvedValue(null)
    expect(await runPushSlot('morning', NOW, { db: fakeDb(tables([mk(1)], {})) })).toEqual({ considered: 1, queued: 0 })
    expect(publish).not.toHaveBeenCalled()
  })

  it('outside the 07:00-21:00 IST window nothing is queued', async () => {
    const late = new Date('2026-11-03T17:00:00Z') // 22:30 IST
    expect((await runPushSlot('evening', late, { db: fakeDb(tables([mk(1)], {})) })).queued).toBe(0)
    expect(publish).not.toHaveBeenCalled()
  })

  it('throws when the subscribers cannot be read', async () => {
    const db = { from: () => { throw new Error('boom') } } as never
    await expect(runPushSlot('morning', NOW, { db })).rejects.toThrow('boom')
  })
})
