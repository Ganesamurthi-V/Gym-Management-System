import { Dumbbell } from 'lucide-react'
import { getWorkoutPageData } from '@/lib/member/member-data'
import { startPageTimer } from '@/lib/perf'
import { getLastWeights, getProgramsDoneToday } from '@/lib/member/progress-data'
import { cookies } from 'next/headers'
import { MY_PROGRAM_COOKIE, workoutToday } from '@/lib/member/todays-workout'
import { todayIST } from '@/lib/utils'
import { getMemberNotifications } from '@/lib/member/notifications'
import { NotificationBell } from '@/components/member/NotificationBell'
import { HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import WorkoutClient from './WorkoutClient'

export default async function WorkoutPage({ searchParams }: { searchParams: Promise<{ program?: string; start?: string }> }) {
  const done = startPageTimer('workout')
  const { program: openProgramId, start } = await searchParams
  const myProgramId = (await cookies()).get(MY_PROGRAM_COOKIE)?.value

  const [data, lastWeights, doneToday, notifications] = await Promise.all([
    getWorkoutPageData(), getLastWeights(), getProgramsDoneToday(), getMemberNotifications(),
  ])
  if (!data) {
    done()
    // Null also means a plan-blocked member: render nothing; the layout shows the notice.
    return null
  }
  const { member, programs } = data
  // Without a chosen program, open the one Home offers today rather than a rest day of another.
  const offered = workoutToday(programs, todayIST())
  const shownId = openProgramId
    ?? (programs.some(p => p.id === myProgramId) || offered.kind !== 'workout' ? undefined : offered.workout.programId)

  done()

  return (
    <>
      <MemberTopBar
        variant="root"
        title="Workout"
        actions={<NotificationBell latestAt={notifications.items[0]?.at ?? null} />}
      />

      {programs.length === 0 ? (
        <>
          <MemberHero>
            <HeroTitle className="mt-1">No programs assigned yet</HeroTitle>
          </MemberHero>
          <MemberBody>
            <div className="flex flex-col items-center py-10 text-center">
              <Dumbbell aria-hidden="true" className="mb-3 h-8 w-8 text-slate-600" />
              <p className="text-base text-slate-500">Your gym will assign workout programs to you soon.</p>
            </div>
          </MemberBody>
        </>
      ) : (
        <WorkoutClient memberId={member.id} programs={programs} lastWeights={lastWeights} doneToday={doneToday} openProgramId={shownId} myProgramId={myProgramId} startNow={start === '1'} />
      )}
    </>
  )
}
