import Link from 'next/link'
import { ChevronRight, Gift } from 'lucide-react'
import { getAttendancePageData, getMemberChallenges } from '@/lib/member/member-data'
import { nextChallenge } from '@/lib/gamification/eventCopy'
import { todayIST } from '@/lib/utils'
import { startPageTimer } from '@/lib/perf'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import AttendanceCalendar from './AttendanceCalendar'

// Dynamic via the auth cookie; see the note in home/page.tsx on why a
// route-level `revalidate` cannot be used for per-user pages.

export default async function AttendancePage() {
  const done = startPageTimer('attendance')

  const [data, challenges] = await Promise.all([getAttendancePageData(), getMemberChallenges()])
  if (!data) {
    done()
    // Null also means a plan-blocked member: render nothing; the layout shows the notice.
    return null
  }
  const { records, thisWeekCount, checkedInDates } = data.attendance
  const today = todayIST()
  const challenge = nextChallenge(challenges, today, checkedInDates.has(today))

  done()

  return (
    <>
      <MemberTopBar variant="sub" title="Attendance" backHref="/m/home" />

      <AttendanceCalendar
        checkedInDates={[...checkedInDates]}
        records={records.map(r => ({ id: r.id, date: r.date, check_out_time: r.check_out_time, created_at: r.created_at }))}
        thisWeekCount={thisWeekCount}
        challenge={challenge && (
          <Link href="/m/rewards" className="tint flex items-center gap-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis">
            <Gift aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-slate-900" />
            <span className="min-w-0 flex-1 break-words">
              <span className="block text-base font-bold leading-[22px] text-slate-900">{challenge.line}</span>
              <span className="block text-[15px] leading-5 text-slate-500">{challenge.detail}</span>
            </span>
            <ChevronRight aria-hidden="true" className="h-[17px] w-[17px] shrink-0 text-slate-900" />
          </Link>
        )}
      />
    </>
  )
}
