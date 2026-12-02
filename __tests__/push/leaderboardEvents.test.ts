import { describe, it, expect, vi, beforeEach } from 'vitest'
import { boardChanges, rankWeeklyBoard, type BoardEntry } from '@/lib/push/boardChanges'
import {
  LEADERBOARD_EVENT_LIMITS, inLeaderboardEventWindow, leaderboardEventHasRoom, leaderboardEventKey, claimLeaderboardEventSlot,
} from '@/lib/push/leaderboardCap'
import { PUSH_COPY, buildPushPayload, shortDate } from '@/lib/push/payload'
import { ESSENTIAL_PUSH_KINDS, PUSH_LIMITS } from '@/types/push'

const store = new Map<string, number>()
vi.mock('@/lib/redis', () => ({
  redis: {
    incr: async (k: string) => { store.set(k, (store.get(k) ?? 0) + 1); return store.get(k)! },
    decr: async (k: string) => { store.set(k, (store.get(k) ?? 0) - 1); return store.get(k)! },
    expire: async () => 1,
  },
}))

const e = (id: string, name: string, days: number, visible = true): BoardEntry => ({ id, name, days, visible })
const ids = (c: ReturnType<typeof boardChanges>) => c.passed.map(p => p.memberId)
const NOTHING = { passed: [], checkerTopRank: null }

describe('rankWeeklyBoard', () => {
  it('ranks by days then name, skips opted-out and zero-day members', () => {
    const r = rankWeeklyBoard([e('d', 'Dev', 0), e('b', 'Bala', 3), e('a', 'Asha', 3), e('h', 'Hide', 6, false), e('c', 'Chitra', 5)])
    expect(r.map(x => [x.id, x.rank])).toEqual([['c', 1], ['a', 2], ['b', 3]])
  })
  it('shares a rank only for the same days and the same name', () => {
    const r = rankWeeklyBoard([e('x', 'Asha', 2), e('y', 'Asha', 2), e('z', 'Bala', 2)])
    expect(r.map(x => x.rank)).toEqual([1, 1, 3])
  })
})

describe('boardChanges', () => {
  const before = [e('a', 'Asha', 3), e('b', 'Bala', 2), e('c', 'Chitra', 2), e('d', 'Dev', 1)]

  it('lists members passed (level or ahead before, behind now) with their new rank, and a top-3 rank for the checker', () => {
    // Chitra 2 -> 3 days: level with Asha (name order keeps Asha first), passes Bala who was level with her.
    const after = before.map(m => (m.id === 'c' ? { ...m, days: 3 } : m))
    const c = boardChanges(before, after, 'c')
    expect(ids(c)).toEqual(['b'])
    expect(c.passed[0].rank).toBe(3)
    expect(c.checkerTopRank).toBe(2) // was #3
  })
  it('gives no top push below rank 3 and none when the rank did not improve', () => {
    const b = [e('a', 'Asha', 5), e('b', 'Bala', 4), e('c', 'Chitra', 3), e('d', 'Dev', 1), e('f', 'Farah', 0)]
    const a = b.map(m => (m.id === 'f' ? { ...m, days: 1 } : m))
    // Farah enters at #5; Dev (1 day, earlier name) stays ahead, so nobody is passed.
    expect(boardChanges(b, a, 'f')).toEqual(NOTHING)
    // Already #1 and still #1.
    expect(boardChanges([e('a', 'Asha', 4), e('b', 'Bala', 2)], [e('a', 'Asha', 5), e('b', 'Bala', 2)], 'a')).toEqual(NOTHING)
  })
  it('a second session on the same day changes nothing', () => {
    expect(boardChanges(before, before, 'b')).toEqual(NOTHING)
  })
  it('a newcomer passes members on the same day count who sort after them', () => {
    const b = [e('a', 'Asha', 2), e('z', 'Zoya', 1)]
    // Meena sorts before Zoya: Meena is #2, Zoya (level or ahead before) drops to #3.
    const c = boardChanges(b, [...b, e('m', 'Meena', 1)], 'm')
    expect(ids(c)).toEqual(['z'])
    expect(c.passed[0].rank).toBe(3)
    expect(c.checkerTopRank).toBe(2)
    // Zzz sorts after Zoya: nobody is passed and #3 is the checker's own rank.
    expect(boardChanges(b, [...b, e('m', 'Zzz', 1)], 'm')).toEqual({ passed: [], checkerTopRank: 3 })
  })
  it('does nothing when the checker opted out', () => {
    expect(boardChanges([e('a', 'Asha', 2), e('m', 'Meena', 1, false)], [e('a', 'Asha', 2), e('m', 'Meena', 2, false)], 'm')).toEqual(NOTHING)
  })
  it('does nothing when the board has fewer than 2 members', () => {
    expect(boardChanges([e('m', 'Meena', 0)], [e('m', 'Meena', 1)], 'm')).toEqual(NOTHING)
  })
  it('never notifies opted-out members (they are not on the board)', () => {
    const b = [e('a', 'Asha', 2), e('h', 'Hide', 2, false), e('m', 'Meena', 2)]
    const a = [e('a', 'Asha', 2), e('h', 'Hide', 2, false), e('m', 'Meena', 3)]
    expect(ids(boardChanges(b, a, 'm'))).toEqual(['a'])
  })
})

describe('leaderboard event cap rules', () => {
  const ist = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 9, h, m) - 5.5 * 3600_000)
  it('allows 05:00 to 21:59 IST only', () => {
    expect(inLeaderboardEventWindow(ist(4, 59))).toBe(false)
    expect(inLeaderboardEventWindow(ist(5))).toBe(true)
    expect(inLeaderboardEventWindow(ist(21, 59))).toBe(true)
    expect(inLeaderboardEventWindow(ist(22))).toBe(false)
  })
  it('allows 2 per member per day', () => {
    expect(LEADERBOARD_EVENT_LIMITS.perDay).toBe(2)
    expect([0, 1, 2, 3].map(leaderboardEventHasRoom)).toEqual([true, true, false, false])
  })
  it('keys by IST day and member, apart from the scheduled counter', () => {
    expect(leaderboardEventKey('m1', new Date('2026-11-09T19:00:00Z'))).toBe('push:lbev:d:20261110:m1')
  })
})

describe('claimLeaderboardEventSlot', () => {
  beforeEach(() => { store.clear(); vi.unstubAllEnvs() })

  it('sends none without Redis (fails closed)', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL
    delete process.env.UPSTASH_REDIS_REST_TOKEN
    expect(await claimLeaderboardEventSlot('m1')).toBe(false)
  })
  it('grants two slots then refuses without leaving the counter above the limit', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example.test')
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token')
    const r = [await claimLeaderboardEventSlot('m1'), await claimLeaderboardEventSlot('m1'), await claimLeaderboardEventSlot('m1')]
    expect(r).toEqual([true, true, false])
    expect([...store.values()]).toEqual([2])
  })
})

describe('event copy', () => {
  it('notice title keeps the label when the gym name is long; body is "title: body"', () => {
    const t = PUSH_COPY.noticeTitle('G'.repeat(80))
    expect(t.length).toBeLessThanOrEqual(PUSH_LIMITS.titleMax)
    expect(t.endsWith(' · Announcement')).toBe(true)
    expect(PUSH_COPY.noticeTitle('Iron Gym')).toBe('Iron Gym · Announcement')
    expect(PUSH_COPY.notice('Closed Sunday', 'Back on Monday')).toBe('📢 Closed Sunday: Back on Monday')
    expect(PUSH_COPY.notice('Closed Sunday', '  ')).toBe('📢 Closed Sunday')
    const p = buildPushPayload('notice', { gymName: 'G', title: 'T', body: PUSH_COPY.notice('t', 'x'.repeat(400)), url: '/m/notifications' })
    expect(p.title).toBe('T')
    expect(p.body.length).toBe(PUSH_LIMITS.bodyMax)
  })
  it('challenge, prize and board texts', () => {
    expect(shortDate('2026-12-05')).toBe('5 Dec')
    expect(PUSH_COPY.challenge('Dec 20 Days', '2026-12-31')).toBe('🎯 New challenge: Dec 20 Days. Ends 31 Dec. Join in!')
    expect(PUSH_COPY.prize('week', 'Free month')).toBe('🏆 You won the weekly leaderboard prize: Free month. Collect it at the desk.')
    expect(PUSH_COPY.prize('month', 'Shaker')).toContain('monthly')
    expect(PUSH_COPY.passed('Akhil P.', 3)).toContain("Akhil P. just moved ahead of you on this week's board. You are #3 now.")
    expect(PUSH_COPY.topRank(1, 'Iron Gym')).toBe("🏆 You are #1 on this week's board at Iron Gym!")
  })
  it('challenge and prize are essential, leaderboard_event is not', () => {
    expect(ESSENTIAL_PUSH_KINDS).toEqual(expect.arrayContaining(['challenge', 'prize']))
    expect(ESSENTIAL_PUSH_KINDS).not.toContain('leaderboard_event')
  })
})
