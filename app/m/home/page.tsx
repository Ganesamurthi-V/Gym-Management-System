import Link from 'next/link'
import { Check, ChevronRight, CreditCard, Flame, Star, TriangleAlert } from 'lucide-react'
import {
  getAssignedWorkoutPrograms, getMemberAttendance, getMembershipPageData, getMemberGamification, recordMemberLogin,
} from '@/lib/member/member-data'
import { StreakBadge } from '@/components/member/StreakBadge'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { DialCaption, DialNumber, DialRing } from '@/components/member/DialRing'
import { weeklyGoalProgress } from '@/lib/gamification/leaderboardDisplay'
import { levelFromXp } from '@/lib/gamification/xp'
import { formatDate } from '@/lib/member/member-utils'
import { getMemberNotifications } from '@/lib/member/notifications'
import { NotificationBell } from '@/components/member/NotificationBell'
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
  const [data, game, programs, notifications, attendance] = await Promise.all([
    getMembershipPageData(),
    getMemberGamification(),
    getAssignedWorkoutPrograms(),
    getMemberNotifications(),
    getMemberAttendance(),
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
  const goal = weeklyGoalProgress(game.daysLast7, game.weeklyGoalDays)
  const remaining = goal.target - goal.done
  const pendingAmount = member.pending_amount > 0 ? member.pending_amount : 0
  const chosenProgramId = (await cookies()).get(MY_PROGRAM_COOKIE)?.value
  const today = todayIST()
  const homePrograms = programsForHome(programs, chosenProgramId)
  const upcoming = upcomingWorkouts(homePrograms, today, 4)
  const todaysCard = upcoming[0]?.isToday ? upcoming[0] : null
  // On a rest day this names the day of the next workout.
  const nextWorkout = todaysCard ? null : upcoming[0]
  const level = levelFromXp(game.xp, game.xpPerLevel)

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
  const needsAttention = alert !== null || pendingAmount > 0

  return (
    <div className="page-wide">
      <MemberTopBar
        variant="root"
        title={gym.name}
        memberName={member.name}
        actions={<NotificationBell latestAt={notifications.items[0]?.at ?? null} />}
      />

      <MemberHero overlap className="[@media(max-height:500px)]:pb-14">
        {/* From md the ring sits beside the title and the week; the link spans both rows so the DOM order stays. */}
        <div className="md:grid md:grid-cols-2 md:grid-rows-[auto_auto] md:gap-x-8">
        {/* The weekly goal is the one question this screen answers first. */}
        <HeroTitle className="mt-0.5 text-balance text-center md:col-start-2 md:row-start-1 md:self-end">
          {goal.reached ? 'Goal reached this week' : `${remaining} more ${remaining === 1 ? 'day' : 'days'} this week`}
        </HeroTitle>
        <Link
          href="/m/attendance"
          aria-label={`${game.daysLast7} of ${goal.target} days done. Open attendance calendar`}
          className="block rounded-3xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-white md:col-span-2 md:col-start-1 md:row-span-2 md:row-start-1 md:grid md:grid-cols-subgrid md:grid-rows-subgrid"
        >
          <DialRing
            className="mx-auto mb-5 mt-[18px] [@media(max-height:600px)]:mb-3 [@media(max-height:600px)]:mt-2 md:col-start-1 md:row-span-2 md:row-start-1 md:my-2 md:self-center"
            value={0}
            segments={{ done: goal.done, total: goal.target }}
            label={`${game.daysLast7} of ${goal.target} days done`}
          >
            <DialNumber><CountUp value={game.daysLast7} /></DialNumber>
            <DialCaption>of {goal.target} days</DialCaption>
          </DialRing>
          <LastSevenDays today={today} attended={attendance.checkedInDates} />
        </Link>
        </div>
      </MemberHero>

      <MemberBody overlap className="md:grid md:grid-cols-2 [@media(max-height:500px)]:items-start">
        {/* Membership or dues that need action come before the workout. */}
        {needsAttention && (
          <section aria-label="Membership" className={cn('tile-float p-[18px] md:flex md:flex-col md:justify-center', homePrograms.length > 0 && (alert ? 'md:row-span-2' : 'md:col-span-2'))}>
            {alert && (
              <>
                <div className="flex items-start gap-3">
                  <TriangleAlert aria-hidden="true" className={cn('h-6 w-6 shrink-0', status === 'expiring' ? 'text-amber-600' : 'text-red-600')} />
                  <div className="min-w-0">
                    <h2 className="text-[19px] font-bold leading-[25px] text-slate-900">{alert.title}</h2>
                    {alert.detail && <p className="text-[15px] leading-[21px] text-slate-500">{alert.detail}</p>}
                  </div>
                </div>
                <Link href="/m/membership/renew" className="pill-btn mt-4 min-h-[52px]">Renew membership</Link>
              </>
            )}
            {pendingAmount > 0 && (
              <div className={cn('flex items-center justify-between gap-3', alert && 'mt-4 border-t border-surface-border pt-3.5')}>
                <p className="min-w-0">
                  <span className="block text-[17px] font-bold leading-[23px] text-red-600">{formatCurrency(pendingAmount)} pending</span>
                  <span className="block text-[15px] leading-5 text-slate-500">Pay here or at the desk</span>
                </p>
                <Link
                  href="/m/membership/pay-due"
                  className="flex min-h-[46px] shrink-0 items-center rounded-full border border-emphasis px-[22px] text-base font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis"
                >
                  Pay now
                </Link>
              </div>
            )}
          </section>
        )}

        {/* Next training */}
        {homePrograms.length > 0 && (
          <Link
            href={todaysCard ? `/m/workout?program=${todaysCard.programId}` : '/m/workout'}
            className={cn(
              'flex items-center justify-between gap-3 py-5 pl-5 pr-[18px] [@media(max-height:600px)]:py-3.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis',
              needsAttention ? 'tile' : 'tile-float',
            )}
          >
            <span className="min-w-0">
              <span className="line-clamp-2 break-words text-[21px] font-bold leading-[27px] tracking-[-0.01em] text-slate-900">
                {todaysCard ? todaysCard.programName : 'Rest day'}
              </span>
              <span className="mt-px block text-[15px] leading-[21px] text-slate-500">
                {todaysCard
                  ? `${todaysCard.exerciseCount} exercise${todaysCard.exerciseCount === 1 ? '' : 's'} today`
                  : nextWorkout ? `Next workout is on ${WEEKDAY_NAMES[nextWorkout.weekday]}` : 'No exercises are scheduled yet'}
              </span>
            </span>
            <span className="flex h-12 shrink-0 items-center rounded-full bg-emphasis px-5 text-base font-bold text-emphasis-fg xs:px-[26px]">
              {todaysCard ? 'Start' : 'View'}
            </span>
          </Link>
        )}

        {/* With nothing above it, this card is the one that floats over the panel. */}
        <section aria-label="Your numbers" className={cn('overflow-hidden', !needsAttention && homePrograms.length === 0 && 'md:col-span-2', needsAttention || homePrograms.length > 0 ? 'tile' : 'tile-float')}>
          <div className="grid grid-cols-2 divide-x divide-surface-border">
            <div className="min-w-0 px-[18px] pb-4 pt-[18px]">
              <p className="flex items-center justify-between text-[15px] font-medium leading-[22px] text-slate-500">
                Streak <Flame aria-hidden="true" className="h-5 w-5 text-slate-600" />
              </p>
              {/* The number is attended days only; the hourglass (inside StreakBadge)
                  is the whole "today is still open" message. */}
              <StreakBadge
                streak={game.streak}
                pending={game.streakPending}
                size="lg"
                suffix={game.streak === 1 ? 'day' : 'days'}
                hideFlame
                showLabel
                className="mt-1.5"
              />
            </div>
            <Link href="/m/rewards" className="block min-w-0 px-[18px] pb-4 pt-[18px] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emphasis">
              <span className="flex items-center justify-between text-[15px] font-medium leading-[22px] text-slate-500">
                Level <Star aria-hidden="true" className="h-5 w-5 text-slate-600" />
              </span>
              <span className="mt-1.5 block text-4xl font-semibold leading-10 tracking-tight tabular-nums text-slate-900">{level.level}</span>
            </Link>
          </div>
          <Link
            href="/m/membership"
            className="flex min-h-[58px] items-center gap-3 border-t border-surface-border pl-[18px] pr-4 text-base focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emphasis"
          >
            <CreditCard aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-slate-600" />
            <span className="flex-1 font-semibold text-slate-900">Membership</span>
            <span className="text-slate-500">{membershipText}</span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-600" />
          </Link>
        </section>

        {pushKey && <PushReminderBanner publicKey={pushKey} />}
      </MemberBody>
    </div>
  )
}

const WEEKDAY_NAMES = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday',
} as const

/** The rolling seven days the goal counts (today last), so the ticks always add up to the number in the ring. */
function LastSevenDays({ today, attended }: Readonly<{ today: string; attended: Set<string> }>) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${today}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() - (6 - i))
    return d.toISOString().slice(0, 10)
  })
  return (
    <span aria-hidden="true" className="flex justify-between md:col-start-2 md:row-start-2 md:mx-auto md:mt-4 md:w-full md:max-w-sm md:self-start">
      {days.map((date, i) => {
        const isToday = date === today
        const done = attended.has(date)
        return (
          <span key={date} className={cn('flex flex-col items-center gap-2 text-[13px] font-semibold leading-4', isToday ? 'text-white' : 'text-hero-muted')}>
            {weekdayOf(date)}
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
