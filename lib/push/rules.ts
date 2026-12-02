/**
 * Pure candidate rules for the scheduled pushes. No I/O: the caller loads the facts (IST dates as
 * 'YYYY-MM-DD' strings) and `today` comes from todayIST(), so nothing here depends on the server's UTC day.
 * Copy carries no numbers or weights (lock screens are public); see PUSH_COPY.
 */
import { dayNumber } from '@/lib/progress/chart'
import { weighInDue, measurementsDue, daysSince } from '@/lib/progress/report'
import { addDays, buildPlan } from '@/lib/progress/plan'
import { quoteForDate } from '@/lib/member/daily-quote'
import type { BodyGoal, BodyLog } from '@/types/progress'
import { PUSH_LIMITS, type PushJob, type PushKind } from '@/types/push'
import { PUSH_COPY } from './payload'

export interface DuePush {
  memberId: string
  kind: PushKind
  /** Dedupe reference; the sender keys on push:{kind}:{ref}:{memberId}. */
  ref: string
  body: string
  url: string
}

export interface MemberPushFacts {
  memberId: string
  /** Latest membership end_date (any row), null when the member has none. */
  latestEnd: string | null
  /** Present only when the member set up body progress (a member_body_profile row). */
  profile: { goal: BodyGoal; heightCm: number; targetWeightKg: number | null; targetDate: string | null } | null
  logs: BodyLog[]
  /** Most recent attendance `date`, null = never attended. */
  lastAttendance: string | null
  /** members.show_on_leaderboard, and false when the gym switched leaderboards off. */
  showOnLeaderboard: boolean
  /** Listed by members_streak_at_risk(); only loaded for the evening slot. */
  streakAtRisk: boolean
}

/** Scheduled minute of the IST day for each slot. Keep in step with infra/set-qstash-schedules.sh. */
export const PUSH_SLOT_MINUTES = {
  morning: 8 * 60,
  body: 11 * 60,
  goal: 14 * 60,
  leaderboard: 17 * 60,
  evening: 20 * 60,
} as const

export type PushSlot = keyof typeof PUSH_SLOT_MINUTES

/** A late delivery is still sent this long after its scheduled minute. */
const SLOT_GRACE_MINUTES = 90
const IST_MS = 5.5 * 3600_000

export const isPushSlot = (s: string): s is PushSlot => Object.prototype.hasOwnProperty.call(PUSH_SLOT_MINUTES, s)

/** True from the slot's minute to 90 minutes later (IST), never reaching the quiet hours. */
export function inSlotWindow(slot: PushSlot, now: Date): boolean {
  const ist = new Date(now.getTime() + IST_MS)
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes()
  const start = PUSH_SLOT_MINUTES[slot]
  return minutes >= start && minutes <= Math.min(start + SLOT_GRACE_MINUTES, PUSH_LIMITS.quietStartHour * 60 - 1)
}

/** 0 = Sunday ... 6 = Saturday, of a calendar date string (no timezone shift). */
export function weekdayOf(date: string): number {
  return new Date(dayNumber(date) * 86_400_000).getUTCDay()
}

/**
 * The one push of a member for a slot, or null without an active membership. `ref` is unique per day and slot.
 * Where one slot and kind can carry different texts, the ref gets a suffix: kind + ref must map to one body
 * within a gym, or QStash drops the second job as a duplicate.
 */
export function candidateFor(f: MemberPushFacts, slot: PushSlot, today: string): DuePush | null {
  if (f.latestEnd === null || f.latestEnd < today) return null
  const day = dayNumber(today)
  const push = (kind: PushKind, body: string, url: string, suffix = ''): DuePush =>
    ({ memberId: f.memberId, kind, ref: `${today}-${slot}${suffix}`, body, url })
  const loggedToday = f.logs.some(l => l.loggedOn === today)

  switch (slot) {
    case 'morning': {
      const left = dayNumber(f.latestEnd) - day
      if (left === 3 || left === 1) return push('expiring', PUSH_COPY.expiring(left), '/m/membership/renew', `-d${left}`)
      if (weekdayOf(today) === 1) return push('weekly_quote', PUSH_COPY.weeklyQuote(quoteForDate(today)), '/m/home')
      return push('motivation', PUSH_COPY.motivation(day), '/m/home')
    }
    case 'body': {
      if (f.profile && !loggedToday) {
        if (measurementsDue(f.logs, today)) return push('measurements', PUSH_COPY.measurements(day), '/m/progress/body')
        if (weighInDue(f.logs, today)) return push('weigh_in', PUSH_COPY.weighIn(day), '/m/progress/body')
      }
      return push('measurements', PUSH_COPY.bodyNudge(day), '/m/progress/body', '-general')
    }
    case 'goal': {
      const { targetDate, targetWeightKg } = f.profile ?? {}
      if (f.profile && !loggedToday && targetDate && targetWeightKg != null) {
        const weights = f.logs
          .filter(l => l.weightKg != null)
          .sort((a, b) => a.loggedOn.localeCompare(b.loggedOn))
        const first = weights[0]
        const last = weights[weights.length - 1]
        const plan = first && last
          ? buildPlan({
              goal: f.profile.goal, heightCm: f.profile.heightCm,
              startWeightKg: first.weightKg as number, startDate: first.loggedOn,
              currentWeightKg: last.weightKg as number, targetWeightKg, targetDate,
            }, today)
          : null
        if (plan?.verdict === 'reached') return push('goal', PUSH_COPY.goalReached(day), '/m/progress/body', '-reached')
        if (targetDate === addDays(today, 7)) return push('goal', PUSH_COPY.goalDateNear(day), '/m/progress/body', '-near')
      }
      return push('goal', PUSH_COPY.goalNudge(day), '/m/progress/body')
    }
    case 'leaderboard':
      // Opted-out members (or boards off) get a different line; offset by 2 so it is not the morning's text again.
      return f.showOnLeaderboard
        ? push('leaderboard', PUSH_COPY.leaderboard(day), '/m/leaderboard')
        : push('motivation', PUSH_COPY.motivation(day + 2), '/m/home')
    case 'evening': {
      if (f.streakAtRisk) return push('streak_risk', PUSH_COPY.streakRisk(day), '/m/attendance')
      if (f.lastAttendance && daysSince(f.lastAttendance, today) >= 3) return push('miss_you', PUSH_COPY.missYou(day), '/m/attendance')
      return push('motivation', PUSH_COPY.eveningMotivation(day), '/m/attendance')
    }
  }
}

/** Max members per published job (one QStash message each). */
export const PUSH_JOB_MEMBER_CHUNK = 200

/**
 * One job per (kind, ref, body, url), split into chunks of PUSH_JOB_MEMBER_CHUNK. Members of a later chunk
 * get a `.cN` suffix on `ref` because publishPushJob's QStash dedup id is push-{kind}-{ref}-{gym}; the
 * chunks hold different members, so the per-member sender key stays unique.
 */
export function groupIntoJobs(gymId: string, picked: DuePush[]): PushJob[] {
  const groups = new Map<string, { first: DuePush; ids: string[] }>()
  for (const p of picked) {
    const key = [p.kind, p.ref, p.body, p.url].join('|')
    const g = groups.get(key) ?? { first: p, ids: [] }
    g.ids.push(p.memberId)
    groups.set(key, g)
  }
  const jobs: PushJob[] = []
  for (const { first, ids } of groups.values()) {
    ids.sort()
    for (let i = 0; i < ids.length; i += PUSH_JOB_MEMBER_CHUNK) {
      const n = i / PUSH_JOB_MEMBER_CHUNK
      jobs.push({
        gymId, kind: first.kind, ref: n === 0 ? first.ref : `${first.ref}.c${n}`,
        // Own tag per day and slot: with the default (the kind) a later push would silently replace an unread one.
        tag: first.ref,
        memberIds: ids.slice(i, i + PUSH_JOB_MEMBER_CHUNK), body: first.body, url: first.url,
      })
    }
  }
  return jobs
}
