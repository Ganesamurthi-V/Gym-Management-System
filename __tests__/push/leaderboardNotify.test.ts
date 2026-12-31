import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { attendedDays } from '@/lib/gamification/streak'
import { addDays, countDaysInWindow, rollingWindow } from '@/lib/gamification/periods'
import { maskName } from '@/lib/gamification/maskName'
import { boardChanges, type BoardEntry } from '@/lib/push/boardChanges'
import { PUSH_COPY } from '@/lib/push/payload'
import { notifyLeaderboardChange } from '@/lib/push/leaderboardEvents'
import type { PushJob } from '@/types/push'

const h = vi.hoisted(() => ({ configured: true, jobs: [] as unknown[] }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => { throw new Error('not used') } }))
vi.mock('@/lib/push/config', () => ({ isPushConfigured: () => h.configured }))
vi.mock('@/lib/push/publish', () => ({ publishPushJob: async (j: unknown) => { h.jobs.push(j) } }))
vi.mock('@/lib/logger', () => ({ logger: { info() {}, warn() {}, error() {} } }))

interface Member { id: string; name: string; show_on_leaderboard: boolean }
interface Row { id: string; member_id: string; date: string; created_at: string | null }
interface Gym { members: Member[]; rows: Row[]; subscribed: string[]; boards?: boolean; failing?: string }

/** 10:00 IST on 9 Nov 2026. */
const NOW = new Date('2026-11-09T04:30:00Z')
const TODAY = '2026-11-09'

function fakeDb(gym: Gym) {
  const reads: Array<{ table: string; filters: Record<string, unknown> }> = []
  const from = (table: string) => {
    const filters: Record<string, unknown> = {}
    let range: [number, number] | null = null
    const run = (single: boolean) => {
      reads.push({ table, filters })
      if (gym.failing === table) return { data: null, error: { message: 'boom' } }
      if (table === 'gym_gamification_settings') return { data: gym.boards === false ? { leaderboards_enabled: false } : null, error: null }
      if (table === 'gyms') return { data: { name: 'Iron Gym' }, error: null }
      let rows: object[] = table === 'members' ? gym.members
        : table === 'attendance' ? gym.rows
          : gym.subscribed.map((member_id, i) => ({ id: `s${i}`, member_id }))
      if (table === 'attendance') {
        rows = (rows as Row[]).filter(r => r.date >= String(filters['gte:date']) && (!filters.member_id || r.member_id === filters.member_id))
      }
      if (range) rows = rows.slice(range[0], range[1] + 1)
      return { data: single ? rows[0] ?? null : rows, error: null }
    }
    const q: Record<string, unknown> = {
      select: () => q,
      order: () => q,
      eq: (c: string, v: unknown) => { filters[c] = v; return q },
      gte: (c: string, v: unknown) => { filters[`gte:${c}`] = v; return q },
      range: (a: number, b: number) => { range = [a, b]; return q },
      maybeSingle: async () => run(true),
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(run(false)).then(ok, no),
    }
    return q
  }
  return { db: { from } as unknown as SupabaseClient, reads }
}

async function notify(gym: Gym, memberId = 'me', attendanceId = 'new') {
  h.jobs.length = 0
  const { db, reads } = fakeDb(gym)
  await notifyLeaderboardChange({ gymId: 'g', memberId, attendanceId, now: NOW }, db)
  return { reads, jobs: h.jobs as PushJob[], tables: reads.map(r => r.table) }
}

const member = (id: string, name: string, show = true): Member => ({ id, name, show_on_leaderboard: show })
const row = (id: string, member_id: string, date: string, created_at: string | null = null): Row => ({ id, member_id, date, created_at })

/** `others` members one day each; the checker ("Zed", sorted last) goes from 1 day to 2 and passes them all. */
function passGym(others: number, subscribed: string[]): Gym {
  const ids = Array.from({ length: others }, (_, i) => `p${String(i).padStart(2, '0')}`)
  return {
    members: [member('me', 'Zed Khan'), ...ids.map(id => member(id, `A ${id}`))],
    rows: [row('old', 'me', addDays(TODAY, -2)), row('new', 'me', TODAY), ...ids.map((id, i) => row(`r${i}`, id, addDays(TODAY, -2)))],
    subscribed,
  }
}
const passedTo = (jobs: PushJob[]) => jobs.filter(j => j.tag === 'lb-passed').map(j => j.memberIds![0])
const gymWideReads = (reads: Array<{ table: string; filters: Record<string, unknown> }>) =>
  reads.filter(r => r.table === 'members' || (r.table === 'attendance' && !r.filters.member_id))

beforeEach(() => { h.configured = true; h.jobs.length = 0 })

describe('notifyLeaderboardChange cheap exits', () => {
  it('reads nothing when push is not configured', async () => {
    h.configured = false
    const r = await notify(passGym(3, ['p00']))
    expect(r.reads).toEqual([])
    expect(r.jobs).toEqual([])
  })

  it('does not read members or attendance when nobody in the gym is subscribed', async () => {
    const r = await notify(passGym(3, []))
    expect(r.tables.sort()).toEqual(['gym_gamification_settings', 'member_push_subscriptions'])
    expect(r.reads.every(x => x.filters.gym_id === 'g')).toBe(true)
  })

  it('a second session on the same day reads only the checker rows', async () => {
    const gym = passGym(3, ['p00', 'me'])
    gym.rows.push(row('morning', 'me', TODAY))
    const r = await notify(gym)
    expect(gymWideReads(r.reads)).toEqual([])
    expect(r.tables).not.toContain('gyms')
    expect(r.jobs).toEqual([])
  })

  it('goes on when the other row today counts for yesterday (saved just after midnight)', async () => {
    const gym = passGym(3, ['p00'])
    // 04:55 IST today with nothing yesterday: that row is yesterday's, so this check-in adds a day.
    gym.rows = [row('early', 'me', TODAY, '2026-11-08T23:25:00Z'), row('new', 'me', TODAY, NOW.toISOString()),
      ...gym.rows.filter(x => x.member_id !== 'me')]
    const r = await notify(gym)
    expect(gymWideReads(r.reads)).toHaveLength(2)
    expect(passedTo(r.jobs)).toEqual(['p00'])
  })

  it('every read is scoped by the gym', async () => {
    const r = await notify(passGym(3, ['p00', 'me']))
    expect(r.reads.filter(x => x.table !== 'gyms').every(x => x.filters.gym_id === 'g')).toBe(true)
  })

  it.each(['member_push_subscriptions', 'attendance', 'members', 'gym_gamification_settings', 'gyms'])('a failed %s read sends nothing and does not throw', async failing => {
    const r = await notify({ ...passGym(3, ['p00', 'me']), failing })
    expect(r.jobs).toEqual([])
  })
})

describe('notifyLeaderboardChange recipients', () => {
  it('30 passed, 3 subscribed: exactly those 3 jobs', async () => {
    const r = await notify(passGym(30, ['p03', 'p25', 'p29']))
    expect(passedTo(r.jobs)).toEqual(['p03', 'p25', 'p29'])
    expect(r.jobs).toHaveLength(3)
  })

  it('the cap of 20 counts subscribed members only', async () => {
    const ids = Array.from({ length: 25 }, (_, i) => `p${String(i + 5).padStart(2, '0')}`)
    const r = await notify(passGym(30, ids))
    expect(passedTo(r.jobs)).toEqual(ids.slice(0, 20))
  })

  it('sends the top-3 job only to a subscribed checker', async () => {
    expect((await notify(passGym(3, ['p00']))).jobs.filter(j => j.tag === 'lb-top')).toEqual([])
    expect((await notify(passGym(3, ['me']))).jobs.map(j => j.tag)).toEqual(['lb-top'])
  })

  it('sends nothing for an opted-out checker or with boards off', async () => {
    const out = passGym(3, ['p00', 'me'])
    out.members[0].show_on_leaderboard = false
    expect((await notify(out)).jobs).toEqual([])
    const off = await notify({ ...passGym(3, ['p00', 'me']), boards: false })
    expect(off.jobs).toEqual([])
    expect(gymWideReads(off.reads)).toEqual([])
  })
})

/** The function as it was before the cheap exits, without the 20 cap, so it can be filtered by subscription. */
function referenceJobs(gym: Gym, gymId: string, memberId: string, attendanceId: string): PushJob[] {
  if (gym.boards === false) return []
  const window = rollingWindow(7, NOW)
  const rows = gym.rows.filter(r => r.date >= addDays(window.start, -1))
  const me = gym.members.find(m => m.id === memberId)
  if (!me || !me.show_on_leaderboard) return []
  const board = (rs: Row[]): BoardEntry[] => gym.members.map(m => ({
    id: m.id, name: m.name, visible: m.show_on_leaderboard,
    days: countDaysInWindow(attendedDays(rs.filter(r => r.member_id === m.id).map(r => ({ date: r.date, createdAt: r.created_at }))), window),
  }))
  const changes = boardChanges(board(rows.filter(r => r.id !== attendanceId)), board(rows), memberId)
  const jobs: PushJob[] = changes.passed.map(p => ({
    gymId, kind: 'leaderboard_event', memberIds: [p.memberId], ref: `passed-${attendanceId}-${p.memberId}`, tag: 'lb-passed',
    body: PUSH_COPY.passed(maskName(me.name), p.rank), url: '/m/leaderboard',
  }))
  if (changes.checkerTopRank !== null) {
    jobs.push({
      gymId, kind: 'leaderboard_event', memberIds: [memberId], ref: `top-${attendanceId}-${memberId}`, tag: 'lb-top',
      body: PUSH_COPY.topRank(changes.checkerTopRank, 'Iron Gym'), url: '/m/leaderboard',
    })
  }
  return jobs
}

describe('notifyLeaderboardChange against the old logic', () => {
  it('publishes the old jobs, filtered to subscribed members, on random gyms', async () => {
    let seed = 7
    const rand = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
    // Saved times: unknown, 00:30 IST (counts for the day before), 09:00 IST.
    const savedAt = (date: string) => [null, `${addDays(date, -1)}T19:00:00Z`, `${date}T03:30:00Z`][rand(3)]
    let published = 0
    for (let n = 0; n < 500; n++) {
      const members = Array.from({ length: 2 + rand(12) }, (_, i) =>
        member(i === 0 ? 'me' : `m${i}`, `${'ABCD'[rand(4)]}sha ${'KLM'[rand(3)]}`, rand(8) !== 0))
      const rows: Row[] = []
      for (const m of members) {
        for (let back = 0; back <= 8; back++) {
          if (rand(4) !== 0) continue
          const date = addDays(TODAY, -back)
          rows.push(row(`${m.id}-${back}`, m.id, date, savedAt(date)))
        }
      }
      rows.push(row('new', 'me', TODAY, rand(4) === 0 ? '2026-11-08T23:25:00Z' : NOW.toISOString()))
      const gym: Gym = { members, rows, subscribed: members.filter(() => rand(2) === 0).map(m => m.id) }
      const expected = referenceJobs(gym, 'g', 'me', 'new').filter(j => gym.subscribed.includes(j.memberIds![0]))
      expect((await notify(gym)).jobs, `gym ${n}`).toEqual(expected)
      published += expected.length
    }
    expect(published).toBeGreaterThan(100)
  })
})
