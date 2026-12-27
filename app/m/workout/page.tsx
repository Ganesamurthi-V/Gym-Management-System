import { Dumbbell, History } from 'lucide-react'
import { getWorkoutPageData } from '@/lib/member/member-data'
import { startPageTimer } from '@/lib/perf'
import { getLastWeights, getProgramsDoneToday } from '@/lib/member/progress-data'
import { cookies } from 'next/headers'
import { MY_PROGRAM_COOKIE } from '@/lib/member/todays-workout'
import { getMemberNotifications } from '@/lib/member/notifications'
import { NotificationBell } from '@/components/member/NotificationBell'
import { HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { MemberTopBar, TopBarButton } from '@/components/member/MemberTopBar'
import WorkoutClient from './WorkoutClient'

export default async function WorkoutPage({ searchParams }: { searchParams: Promise<{ program?: string }> }) {
  const done = startPageTimer('workout')
  const { program: openProgramId } = await searchParams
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

  done()

  return (
    <>
      <MemberTopBar
        variant="root"
        title="Workout"
        memberName={member.name}
        actions={
          <>
            <NotificationBell latestAt={notifications.items[0]?.at ?? null} />
            <TopBarButton href="/m/progress/workouts" label="Workout history">
              <History aria-hidden="true" className="h-[22px] w-[22px]" strokeWidth={1.75} />
            </TopBarButton>
          </>
        }
      />

      {programs.length === 0 ? (
        <>
          <MemberHero overlap>
            <HeroTitle className="mt-1">No programs assigned yet</HeroTitle>
          </MemberHero>
          <MemberBody overlap>
            <div className="tile-float flex flex-col items-center px-5 py-10 text-center">
              <Dumbbell aria-hidden="true" className="mb-3 h-8 w-8 text-slate-600" />
              <p className="text-base text-slate-500">Your gym will assign workout programs to you soon.</p>
            </div>
          </MemberBody>
        </>
      ) : (
        <WorkoutClient memberId={member.id} programs={programs} lastWeights={lastWeights} doneToday={doneToday} openProgramId={openProgramId} myProgramId={myProgramId} />
      )}
    </>
  )
}
