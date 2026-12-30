import Link from 'next/link'
import { Check, CreditCard, Flame, Star } from 'lucide-react'
import {
  getAssignedWorkoutPrograms, getMemberAttendance, getMembershipPageData, getMemberGamification, recordMemberLogin,
} from '@/lib/member/member-data'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { DialCaption, DialNumber, DialRing } from '@/components/member/DialRing'
import { formatCount, weeklyGoalProgress } from '@/lib/gamification/leaderboardDisplay'
import { levelFromXp } from '@/lib/gamification/xp'
import { formatDate } from '@/lib/member/member-utils'
import { getMemberNotifications } from '@/lib/member/notifications'
import { NotificationBell } from '@/components/member/NotificationBell'
import { LinkRow } from '@/components/member/Rows'
import { getProgramsDoneToday } from '@/lib/member/progress-data'
import { daysThisWeek, weekDates } from '@/lib/member/week'
import { startPageTimer } from '@/lib/perf'
import { cn, formatCurrency, todayIST } from '@/lib/utils'
import { cookies } from 'next/headers'
import { upcomingWorkouts, programsForHome, weekdayOf, MY_PROGRAM_COOKIE } from '@/lib/member/todays-workout'
import { PushReminderBanner } from '@/components/member/PushReminderBanner'
import { CountUp } from '@/components/ui/motion'
import { isPushConfigured, vapidPublicKey } from '@/lib/push/config'

// No `revalidate` export: this page reads the auth cookie, which already makes
// it dynamic. A route-level `revalidate` cannot cache per-user responses in the
// shared Full Route Cache, so it would be a no-op here. Repeat navigations are
// served instantly from the client Router Cache instead — see
// `experimental.staleTimes` in next.config.mjs and the prefetching BottomNav.

export default async function HomePage() {
  const done = startPageTimer('home')

  // member + gym + memberships fetched in parallel (one round trip, not three).
  // The gamification RPC resolves the member from the session, so it joins the
  // same parallel batch instead of waiting for the member row.
  const [data, game, programs, notifications, attendance, doneToday] = await Promise.all([
    getMembershipPageData(),
    getMemberGamification(),
    getAssignedWorkoutPrograms(),
    getMemberNotifications(),
    getMemberAttendance(),
    getProgramsDoneToday(),
  ])
  if (!data) {
    done()
    // Null also means a plan-blocked member: render nothing; the layout shows the notice.
    return null
  }
  const { member, gym, state } = data
  const { status, daysLeft, latest } = state

  // Stamp login. Runs via after() once the response is flushed, and is
  // throttled to once per 30 min, so it costs the page nothing.
  recordMemberLogin(member.id, member.gym_id, member.last_portal_login)

  done()

  const pushKey = isPushConfigured() ? vapidPublicKey() : null
  const today = todayIST()
  // The member's own week, Sunday to Saturday.
  const weekDays = daysThisWeek(attendance.checkedInDates, today)
  const goal = weeklyGoalProgress(weekDays, game.weeklyGoalDays)
  const remaining = goal.target - goal.done
  const weekText = weekDays > goal.target ? `${weekDays} days this week, goal ${goal.target}` : `${weekDays} of ${goal.target} days done`
  const pendingAmount = member.pending_amount > 0 ? member.pending_amount : 0
  const chosenProgramId = (await cookies()).get(MY_PROGRAM_COOKIE)?.value
  const homePrograms = programsForHome(programs, chosenProgramId)
  const upcoming = upcomingWorkouts(homePrograms, today, 4)
  const todaysCard = upcoming[0]?.isToday ? upcoming[0] : null
  // On a rest day this names the day of the next workout.
  const nextWorkout = todaysCard ? null : upcoming[0]
  const level = levelFromXp(game.xp, game.xpPerLevel)
  const loggedToday = !!todaysCard && doneToday.includes(todaysCard.programName)
  const sets = todaysCard ? setCount(homePrograms.find(p => p.id === todaysCard.programId)?.schedule, todaysCard.weekday) : 0

  const plan = latest ? `${latest.plan.charAt(0).toUpperCase()}${latest.plan.slice(1)} plan` : ''
  const alert = {
    active: null,
    expiring: {
      title: daysLeft === 0 ? 'Membership ends today' : `Membership ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
      detail: latest ? `Your ${plan} ends on ${formatDate(latest.end_date)}.` : null,
    },
    expired: { title: 'Membership expired', detail: latest ? `Your ${plan} ended on ${formatDate(latest.end_date)}.` : null },
    none: { title: 'No active membership', detail: null },
  }[status]
  const membershipText = {
    active: `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`,
    expiring: `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`,
    expired: 'Expired',
    none: 'None',
  }[status]

  return (
    <div>
      <MemberTopBar
        variant="root"
        title={gym.name}
        actions={<NotificationBell latestAt={notifications.items[0]?.at ?? null} />}
      />

      <MemberHero>
        {/* The weekly goal is the one question this screen answers first. */}
        <HeroTitle className="text-balance text-center">
          {goal.reached ? 'Goal reached this week' : `${remaining} more ${remaining === 1 ? 'day' : 'days'} this week`}
        </HeroTitle>
        <p className="mt-0.5 text-center text-[15px] leading-5 text-hero-muted">
          {attendance.checkedInDates.has(today) ? 'You are checked in today' : 'Check in at the gym desk or by fingerprint'}
        </p>
        <Link
          href="/m/attendance"
          aria-label={`${weekText}. Open attendance calendar`}
          className="mx-auto mt-3.5 block max-w-sm rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-white [@media(max-height:600px)]:mt-2"
        >
          <DialRing
            size={196}
            // The canvas keeps every tick grey; only the day segments light up (the lit ticks are the one circle with a stroke attribute).
            className="mx-auto [&_circle[stroke]]:hidden"
            value={0}
            segments={{ done: goal.done, total: goal.target }}
            label={weekText}
          >
            <DialNumber><CountUp value={weekDays} /></DialNumber>
            {/* Past the goal, "5 of 3" reads like a mistake. */}
            <DialCaption>{weekDays > goal.target ? 'days this week' : `of ${goal.target} days`}</DialCaption>
          </DialRing>
          <Week today={today} attended={attendance.checkedInDates} />
        </Link>
      </MemberHero>

      <MemberBody>
        {/* Membership or dues that need action come before the workout. */}
        {(alert !== null || pendingAmount > 0) && (
          <section aria-label="Membership" className="rounded-2xl bg-red-50 p-4">
            {alert && (
              <>
                <h2 className="text-[19px] font-bold leading-[25px] text-red-600">{alert.title}</h2>
                {alert.detail && <p className="mt-0.5 text-base leading-[22px] text-slate-500">{alert.detail}</p>}
                <Link href="/m/membership/renew" className="pill-btn mt-3.5">Renew membership</Link>
              </>
            )}
            {pendingAmount > 0 && (
              <div className={cn('flex items-center justify-between gap-3', alert && 'mt-4 border-t border-surface-border pt-4')}>
                <p className="min-w-0">
                  <span className="block text-[19px] font-bold leading-[25px] text-red-600">{formatCurrency(pendingAmount)} pending</span>
                  <span className="block text-base leading-[22px] text-slate-500">Pay here or at the desk</span>
                </p>
                <Link href="/m/membership/pay-due" className="pill-btn-outline min-h-[48px] w-auto shrink-0">Pay now</Link>
              </div>
            )}
          </section>
        )}

        {/* Next training */}
        {homePrograms.length > 0 && (
          <section aria-label="Next workout" className="tint flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="line-clamp-2 break-words text-2xl font-bold leading-[30px] tracking-[-0.01em] text-slate-900">
                {todaysCard ? todaysCard.programName : 'Rest day'}
              </h2>
              <p className="text-base leading-[22px] text-slate-500">
                {!todaysCard
                  ? nextWorkout ? `Next workout is on ${WEEKDAY_NAMES[nextWorkout.weekday]}` : 'No exercises are scheduled yet'
                  : loggedToday ? 'Done today'
                  : `${todaysCard.exerciseCount} exercise${todaysCard.exerciseCount === 1 ? '' : 's'}, ${sets} set${sets === 1 ? '' : 's'}`}
              </p>
            </div>
            <Link
              href={!todaysCard ? '/m/workout' : `/m/workout?program=${todaysCard.programId}${loggedToday ? '' : '&start=1'}`}
              className="pill-btn min-h-[52px] w-auto shrink-0 px-[22px]"
            >
              {todaysCard && !loggedToday ? 'Start' : 'View'}
            </Link>
          </section>
        )}

        <div>
          <div className="flex divide-x divide-surface-border pb-[18px]">
            <Link href="/m/attendance" className="min-w-0 flex-1 pr-[18px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis">
              <span className="flex items-center justify-between font-semibold text-slate-900">
                Streak <Flame aria-hidden="true" className="h-5 w-5" />
              </span>
              <span className="mt-0.5 block text-4xl font-bold leading-10 tracking-[-0.02em] tabular-nums text-slate-900">
                {game.streak} <span className="text-[17px] font-semibold tracking-normal">{game.streak === 1 ? 'day' : 'days'}</span>
              </span>
              <span className="block text-[15px] leading-5 text-slate-500">
                {game.streak === 0 ? 'Check in to start one'
                  : game.streakPending ? 'Check in today to keep it'
                  : `Best: ${game.longestStreak} ${game.longestStreak === 1 ? 'day' : 'days'}`}
              </span>
            </Link>
            <Link href="/m/rewards" className="min-w-0 flex-1 pl-[18px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis">
              <span className="flex items-center justify-between font-semibold text-slate-900">
                Level <Star aria-hidden="true" className="h-5 w-5" />
              </span>
              <span className="mt-0.5 block text-4xl font-bold leading-10 tracking-[-0.02em] tabular-nums text-slate-900">{level.level}</span>
              <span className="block text-[15px] leading-5 text-slate-500">
                {formatCount(level.xpForNextLevel - level.xpInLevel)} XP to level {level.level + 1}
              </span>
            </Link>
          </div>
          <div className="border-y border-surface-border">
            <LinkRow
              href="/m/membership"
              icon={CreditCard}
              title="Membership"
              right={<span className={cn('font-semibold', status !== 'active' && 'text-red-600')}>{membershipText}</span>}
            />
          </div>
        </div>

        {pushKey && <PushReminderBanner publicKey={pushKey} />}
      </MemberBody>
    </div>
  )
}

/** Sets in one day of a program, counted as the Workout screen does (first week; at least one per exercise). */
function setCount(schedule: unknown, day: string): number {
  const entries = (schedule as Record<string, unknown> | null | undefined)?.[day]
  if (!Array.isArray(entries)) return 0
  return (entries as { progressions?: Record<string, unknown[]> }[]).reduce((total, ex) => {
    const weeks = Object.keys(ex.progressions ?? {}).map(Number).sort((a, b) => a - b)
    return total + Math.max(ex.progressions?.[weeks[0]]?.length ?? 0, 1)
  }, 0)
}

const WEEKDAY_NAMES = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday',
} as const

/** Sunday to Saturday; days still to come are plain empty circles. */
function Week({ today, attended }: Readonly<{ today: string; attended: Set<string> }>) {
  return (
    <span aria-hidden="true" className="mt-3.5 flex justify-between [@media(max-height:600px)]:mt-2">
      {weekDates(today).map((date, i) => {
        const isToday = date === today
        const done = attended.has(date)
        return (
          <span key={date} className={cn('flex w-[42px] min-w-0 flex-col items-center gap-[7px] text-sm leading-[18px]', isToday ? 'font-bold text-white' : 'font-semibold text-hero-muted')}>
            {isToday ? 'Today' : weekdayOf(date)}
            <span
              className={cn(
                'animate-dial-sweep flex h-8 w-8 items-center justify-center rounded-full',
                done ? 'bg-hero-silver text-ink-950' : isToday ? 'border-2 border-white' : 'border-[1.5px] border-hero-line',
              )}
              // One after another, following the ring above.
              style={{ animationDelay: `${200 + i * 70}ms` }}
            >
              {done && <Check className="h-4 w-4" strokeWidth={3} />}
            </span>
          </span>
        )
      })}
    </span>
  )
}
