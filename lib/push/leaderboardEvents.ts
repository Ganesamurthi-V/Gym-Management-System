import 'server-only'
import { after } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import { logger } from '@/lib/logger'
import { attendedDays } from '@/lib/gamification/streak'
import { addDays, countDaysInWindow, istToday, rollingWindow } from '@/lib/gamification/periods'
import { BOARD_WINDOW_DAYS } from '@/lib/gamification/constants'
import { maskName } from '@/lib/gamification/maskName'
import type { AttendanceStamp } from '@/lib/gamification/types'
import { boardChanges, type BoardEntry } from './boardChanges'
import { isPushConfigured } from './config'
import { inLeaderboardEventWindow } from './leaderboardCap'
import { PUSH_COPY } from './payload'
import { publishPushJob } from './publish'

/** A tie group can be large; the daily cap per member still applies, this only bounds the QStash messages of one check-in. */
const MAX_PASSED_RECIPIENTS = 20
const PAGE = 1000

/** All rows of a query, a page at a time (PostgREST caps one response at 1000 rows). Returns null on error. */
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[] | null> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) { logger.error('leaderboard_push_read_failed', { error: error.message }); return null }
    out.push(...(data ?? []))
    if (!data || data.length < PAGE) return out
  }
}

type Row = { id: string; member_id: string; date: string; created_at: string | null }

/**
 * Publishes the leaderboard pushes caused by one check-in: "X moved ahead of you" to the members just passed, and
 * a top-3 message to the checker. `db` is a service-role client; every query is scoped by `gymId`, which the caller
 * resolved on the server (kiosk session or device serial), never from a request body. Never throws.
 */
export async function notifyLeaderboardChange(
  args: { gymId: string; memberId: string; attendanceId: string; now?: Date },
  injectedDb?: SupabaseClient,
): Promise<void> {
  try {
    // publishPushJob would drop every job anyway.
    if (!isPushConfigured()) return
    const db = injectedDb ?? createAdminClient()
    const { gymId, memberId, attendanceId } = args
    const now = args.now ?? new Date()
    if (!inLeaderboardEventWindow(now)) return

    // Missing row = defaults = boards on.
    const [{ data: settings, error: settingsError }, subscriptions] = await Promise.all([
      db.from('gym_gamification_settings').select('leaderboards_enabled').eq('gym_id', gymId).maybeSingle(),
      fetchAll<{ member_id: string }>((from, to) =>
        db.from('member_push_subscriptions').select('member_id').eq('gym_id', gymId).order('id').range(from, to)),
    ])
    if (settingsError) { logger.error('leaderboard_push_settings_failed', { error: settingsError.message }); return }
    if (settings?.leaderboards_enabled === false) return
    // Only subscribed members can receive anything.
    if (!subscriptions || subscriptions.length === 0) return
    const subscribed = new Set(subscriptions.map(s => s.member_id))

    const window = rollingWindow(BOARD_WINDOW_DAYS.week, now)
    // One day before the window: an effective day can fall back to the previous date (see attendedDays).
    const attendance = () => db.from('attendance').select('id, member_id, date, created_at').eq('gym_id', gymId)
      .gte('date', addDays(window.start, -1))
    const daysOf = (stamps: AttendanceStamp[]) => countDaysInWindow(attendedDays(stamps), window)
    const toStamp = (r: Row): AttendanceStamp => ({ date: r.date, createdAt: r.created_at })

    // Only the checker's days can differ between the board without and with this row. If their count is the same,
    // both boards are equal and nothing can be sent, so the gym-wide reads are skipped.
    const own = await fetchAll<Row>((from, to) => attendance().eq('member_id', memberId).order('id').range(from, to))
    if (!own) return
    if (daysOf(own.map(toStamp)) === daysOf(own.filter(r => r.id !== attendanceId).map(toStamp))) return

    const [members, rows] = await Promise.all([
      fetchAll<{ id: string; name: string; show_on_leaderboard: boolean }>((from, to) =>
        db.from('members').select('id, name, show_on_leaderboard').eq('gym_id', gymId).order('id').range(from, to)),
      fetchAll<Row>((from, to) => attendance().order('id').range(from, to)),
    ])
    if (!members || !rows) return

    const me = members.find(m => m.id === memberId)
    if (!me || !me.show_on_leaderboard) return

    const stamps = new Map<string, AttendanceStamp[]>()
    const stampsBefore = new Map<string, AttendanceStamp[]>()
    for (const r of rows) {
      const s = toStamp(r)
      stamps.set(r.member_id, [...(stamps.get(r.member_id) ?? []), s])
      if (r.id !== attendanceId) stampsBefore.set(r.member_id, [...(stampsBefore.get(r.member_id) ?? []), s])
    }
    const board = (by: Map<string, AttendanceStamp[]>): BoardEntry[] => members.map(m => ({
      id: m.id, name: m.name, visible: m.show_on_leaderboard,
      days: daysOf(by.get(m.id) ?? []),
    }))

    const changes = boardChanges(board(stampsBefore), board(stamps), memberId)
    // Filtered before the cap, so unsubscribed members do not use up its places.
    const passed = changes.passed.filter(p => subscribed.has(p.memberId)).slice(0, MAX_PASSED_RECIPIENTS)
    const topRank = subscribed.has(memberId) ? changes.checkerTopRank : null
    if (passed.length === 0 && topRank === null) return

    const { data: gym, error: gymError } = await db.from('gyms').select('name').eq('id', gymId).maybeSingle()
    if (gymError || !gym) { logger.error('leaderboard_push_gym_failed', { error: gymError?.message }); return }

    const checkerName = maskName(me.name)
    const jobs = passed.map(p => publishPushJob({
      gymId, kind: 'leaderboard_event', memberIds: [p.memberId],
      // One body per member, so the ref carries the member: the QStash dedup id is push-{kind}-{ref}-{gym}.
      ref: `passed-${attendanceId}-${p.memberId}`, tag: 'lb-passed',
      body: PUSH_COPY.passed(checkerName, p.rank), url: '/m/leaderboard',
    }))
    if (topRank !== null) {
      jobs.push(publishPushJob({
        gymId, kind: 'leaderboard_event', memberIds: [memberId],
        ref: `top-${attendanceId}-${memberId}`, tag: 'lb-top',
        body: PUSH_COPY.topRank(topRank, gym.name ?? 'your gym'), url: '/m/leaderboard',
      }))
    }
    await Promise.all(jobs)
  } catch (err) {
    logger.error('leaderboard_push_failed', { error: err instanceof Error ? err.message : String(err) })
  }
}

/**
 * Call after a successful CHECK-IN only. Runs once the response is sent so the kiosk is never slowed. Only a check-in
 * made today counts (an owner back-dating a day changes no live rank), and a device punch older than 10 minutes
 * (offline backlog) is ignored so a reconnect does not fire a burst of "moved ahead" messages.
 */
export function scheduleLeaderboardPush(
  args: { gymId: string; memberId: string; attendanceId: string | null; date: string; at?: Date },
): void {
  const now = new Date()
  const { attendanceId } = args
  if (!attendanceId || args.date !== istToday(now)) return
  if (args.at && now.getTime() - args.at.getTime() > 10 * 60_000) return
  const run = () => notifyLeaderboardChange({ gymId: args.gymId, memberId: args.memberId, attendanceId, now })
  try {
    after(run)
  } catch {
    // Outside a request scope (tests, scripts): run it in the background; notifyLeaderboardChange never throws.
    void run()
  }
}
