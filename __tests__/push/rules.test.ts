import { describe, it, expect } from 'vitest'
import {
  candidateFor, groupIntoJobs, inSlotWindow, isPushSlot, weekdayOf, PUSH_SLOT_MINUTES,
  type MemberPushFacts, type DuePush, type PushSlot,
} from '@/lib/push/rules'
import { istToday } from '@/lib/gamification/periods'
import { PUSH_COPY } from '@/lib/push/payload'
import { quoteForDate } from '@/lib/member/daily-quote'
import { dayNumber } from '@/lib/progress/chart'
import type { BodyLog } from '@/types/progress'

const log = (loggedOn: string, weightKg: number | null, waistCm: number | null = null): BodyLog => ({
  id: loggedOn, loggedOn, weightKg, waistCm, chestCm: null, hipsCm: null, armCm: null, thighCm: null,
})
const base = (over: Partial<MemberPushFacts> = {}): MemberPushFacts => ({
  memberId: 'm1', latestEnd: '2099-01-01', profile: null, logs: [], lastAttendance: null,
  showOnLeaderboard: true, streakAtRisk: false, ...over,
})
const SLOTS = Object.keys(PUSH_SLOT_MINUTES) as PushSlot[]
const TUE = '2026-11-10'
const day = dayNumber(TUE)
const profile = { goal: 'lose_fat' as const, heightCm: 170, targetWeightKg: null, targetDate: null }

describe('active membership', () => {
  it('one candidate per slot with a per-day, per-slot ref; the end date itself is still active', () => {
    for (const slot of SLOTS) {
      expect(candidateFor(base({ latestEnd: TUE }), slot, TUE)?.ref.startsWith(`${TUE}-${slot}`)).toBe(true)
    }
  })
  it('nothing when expired or without a membership', () => {
    for (const slot of SLOTS) {
      expect(candidateFor(base({ latestEnd: '2026-11-09' }), slot, TUE)).toBeNull()
      expect(candidateFor(base({ latestEnd: null, streakAtRisk: true }), slot, TUE)).toBeNull()
    }
  })
})

describe('morning', () => {
  it('expiring exactly 3 and 1 day before, across a year end', () => {
    expect(candidateFor(base({ latestEnd: '2027-01-02' }), 'morning', '2026-12-30')).toMatchObject({
      kind: 'expiring', ref: '2026-12-30-morning-d3', body: PUSH_COPY.expiring(3), url: '/m/membership/renew',
    })
    expect(candidateFor(base({ latestEnd: '2026-03-01' }), 'morning', '2026-02-28'))
      .toMatchObject({ kind: 'expiring', ref: '2026-02-28-morning-d1', body: PUSH_COPY.expiring(1) })
    expect(candidateFor(base({ latestEnd: '2026-11-12' }), 'morning', TUE)?.kind).toBe('motivation')
  })
  it('motivation, and the weekly quote on Mondays', () => {
    expect(candidateFor(base(), 'morning', TUE)).toMatchObject({ kind: 'motivation', url: '/m/home', body: PUSH_COPY.motivation(day) })
    expect(weekdayOf('2026-11-02')).toBe(1)
    expect(candidateFor(base(), 'morning', '2026-11-02')).toMatchObject({
      kind: 'weekly_quote', url: '/m/home', body: PUSH_COPY.weeklyQuote(quoteForDate('2026-11-02')),
    })
  })
})

describe('body', () => {
  const run = (over: Partial<MemberPushFacts>) => candidateFor(base(over), 'body', TUE)
  it('measurements first, then weigh-in', () => {
    expect(run({ profile })).toMatchObject({ kind: 'measurements', body: PUSH_COPY.measurements(day), url: '/m/progress/body' })
    expect(run({ profile, logs: [log('2026-11-03', 80, 90)] })).toMatchObject({ kind: 'weigh_in', body: PUSH_COPY.weighIn(day) })
  })
  it('general nudge without a profile, with nothing due, or after logging today', () => {
    for (const over of [{}, { profile, logs: [log('2026-11-08', 80, 90)] }, { profile, logs: [log(TUE, 80)] }]) {
      expect(run(over)).toMatchObject({ kind: 'measurements', ref: `${TUE}-body-general`, body: PUSH_COPY.bodyNudge(day) })
    }
  })
})

describe('goal', () => {
  const p = { ...profile, targetWeightKg: 70, targetDate: '2026-11-17' }
  const run = (over: Partial<MemberPushFacts>) => candidateFor(base(over), 'goal', TUE)
  it('near exactly 7 days before the target date, and reached by buildPlan', () => {
    expect(run({ profile: p, logs: [log('2026-11-09', 78, 90)] })).toMatchObject({ kind: 'goal', body: PUSH_COPY.goalDateNear(day) })
    expect(run({ profile: { ...p, targetDate: '2026-11-16' }, logs: [log('2026-11-09', 78, 90)] })?.body).toBe(PUSH_COPY.goalNudge(day))
    expect(run({ profile: { ...p, targetDate: '2027-02-01' }, logs: [log('2026-09-01', 80), log('2026-11-09', 69.5, 90)] }))
      .toMatchObject({ kind: 'goal', body: PUSH_COPY.goalReached(day), url: '/m/progress/body' })
  })
  it('general nudge without a profile; stay_fit never counts as reached', () => {
    expect(run({})).toMatchObject({ kind: 'goal', ref: `${TUE}-goal`, body: PUSH_COPY.goalNudge(day) })
    const fit = { ...p, goal: 'stay_fit' as const, targetDate: '2027-02-01' }
    expect(run({ profile: fit, logs: [log('2026-11-09', 60, 90)] })?.body).toBe(PUSH_COPY.goalNudge(day))
  })
})

describe('leaderboard', () => {
  it('links the leaderboard; opted-out members get a motivation unlike the morning one', () => {
    expect(candidateFor(base(), 'leaderboard', TUE)).toMatchObject({ kind: 'leaderboard', url: '/m/leaderboard' })
    const out = candidateFor(base({ showOnLeaderboard: false }), 'leaderboard', TUE)
    expect(out).toMatchObject({ kind: 'motivation', url: '/m/home' })
    expect(out?.body).not.toBe(candidateFor(base(), 'morning', TUE)?.body)
  })
})

describe('evening', () => {
  const run = (over: Partial<MemberPushFacts>, today = TUE) => candidateFor(base(over), 'evening', today)
  it('streak risk beats we-miss-you', () => {
    expect(run({ streakAtRisk: true, lastAttendance: '2026-11-01' })).toMatchObject({ kind: 'streak_risk', url: '/m/attendance' })
  })
  it('we-miss-you from 3 days, else evening motivation (also when never attended)', () => {
    expect(run({ lastAttendance: '2026-11-07' })).toMatchObject({ kind: 'miss_you', url: '/m/attendance' })
    expect(run({ lastAttendance: '2026-12-29' }, '2027-01-01')?.kind).toBe('miss_you')
    for (const lastAttendance of ['2026-11-08', null]) {
      expect(run({ lastAttendance })).toMatchObject({ kind: 'motivation', url: '/m/attendance', body: PUSH_COPY.eveningMotivation(day) })
    }
  })
})

describe('slot windows (IST)', () => {
  const at = (hhmm: string) => new Date(`2026-11-10T${hhmm}:00+05:30`)
  it('runs from the scheduled minute to 90 minutes later, evening only until 20:59', () => {
    for (const [slot, from, to, before, after] of [
      ['morning', '08:00', '09:30', '07:59', '09:31'],
      ['body', '11:00', '12:30', '10:59', '12:31'],
      ['goal', '14:00', '15:30', '13:59', '15:31'],
      ['leaderboard', '17:00', '18:30', '16:59', '18:31'],
      ['evening', '20:00', '20:59', '19:59', '21:00'],
    ] as const) {
      expect([from, to, before, after].map(t => inSlotWindow(slot, at(t))), slot).toEqual([true, true, false, false])
    }
  })
  it('knows only the five slots', () => {
    expect(SLOTS).toHaveLength(5)
    expect(SLOTS.every(isPushSlot)).toBe(true)
    expect(isPushSlot('toString')).toBe(false)
    expect(isPushSlot('night')).toBe(false)
  })
})

describe('IST vs UTC around midnight', () => {
  it('Monday starts on Sunday 18:30 UTC', () => {
    const sunUtc = new Date('2026-11-01T19:00:00Z') // 00:30 IST Monday
    expect(istToday(sunUtc)).toBe('2026-11-02')
    expect(weekdayOf(istToday(sunUtc))).toBe(1)
    const monUtcLate = new Date('2026-11-02T19:00:00Z') // Tuesday 00:30 IST
    expect(weekdayOf(istToday(monUtcLate))).toBe(2)
  })
})

describe('QStash dedup safety', () => {
  const target = { ...profile, targetWeightKg: 70, targetDate: '2026-11-17' }
  const variety: Partial<MemberPushFacts>[] = [
    {}, { latestEnd: '2026-11-11' }, { latestEnd: '2026-11-13' }, { profile }, { profile, logs: [log('2026-11-03', 80, 90)] },
    { profile: target, logs: [log('2026-11-09', 78, 90)] },
    { profile: { ...target, targetDate: '2027-02-01' }, logs: [log('2026-09-01', 80), log('2026-11-09', 69.5, 90)] },
    { showOnLeaderboard: false }, { streakAtRisk: true }, { lastAttendance: '2026-11-01' },
  ]
  it('never gives two jobs of one gym the same kind and ref, across slots and days', () => {
    const ids: string[] = []
    for (const today of ['2026-11-09', TUE, '2026-11-11', '2026-11-12']) {
      for (const slot of SLOTS) {
        const due = variety.flatMap((over, i) => candidateFor(base({ ...over, memberId: `m${i}` }), slot, today) ?? [])
        ids.push(...groupIntoJobs('g', due).map(j => `push-${j.kind}-${j.ref}-${j.gymId}`))
      }
    }
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('groupIntoJobs', () => {
  const d = (memberId: string, ref = 'r', body = 'b'): DuePush => ({ memberId, kind: 'expiring', ref, body, url: '/m/home' })
  it('groups same kind/ref/body into one job, tagged with the ref', () => {
    const jobs = groupIntoJobs('g', [d('b'), d('a'), d('c', 'other')])
    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({ gymId: 'g', ref: 'r', tag: 'r', memberIds: ['a', 'b'] })
  })
  it('chunks at 200 with distinct refs', () => {
    const jobs = groupIntoJobs('g', Array.from({ length: 450 }, (_, i) => d(`m${String(i).padStart(3, '0')}`)))
    expect(jobs.map(j => j.memberIds!.length)).toEqual([200, 200, 50])
    expect(jobs.map(j => j.ref)).toEqual(['r', 'r.c1', 'r.c2'])
  })
})
