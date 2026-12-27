import { getAttendancePageData } from '@/lib/member/member-data'
import { startPageTimer } from '@/lib/perf'
import { CountUp } from '@/components/ui/motion'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import AttendanceCalendar from './AttendanceCalendar'

// Dynamic via the auth cookie; see the note in home/page.tsx on why a
// route-level `revalidate` cannot be used for per-user pages.

export default async function AttendancePage() {
  const done = startPageTimer('attendance')

  const data = await getAttendancePageData()
  if (!data) {
    done()
    // Null also means a plan-blocked member: render nothing; the layout shows the notice.
    return null
  }
  const { records, thisMonthCount, thisWeekCount, totalCount, checkedInDates } = data.attendance

  done()

  const stats = [
    { label: 'This month', value: thisMonthCount },
    { label: 'This week',  value: thisWeekCount },
    { label: 'Total',      value: totalCount },
  ]

  const statTile = (
    <section aria-label="Attendance totals" className="tile-float grid grid-cols-3 divide-x divide-surface-border p-[18px]">
      {stats.map(({ label, value }) => (
        <div key={label} className="min-w-0 pl-3.5 first:pl-1">
          <p className="text-[15px] leading-5 text-slate-500">{label}</p>
          <p className="text-[22px] font-semibold leading-[30px] tabular-nums text-slate-900"><CountUp value={value} /></p>
        </div>
      ))}
    </section>
  )

  return (
    <div className="page-wide">
      <MemberTopBar variant="sub" title="Attendance" backHref="/m/home" />

      {/* Calendar first (client component with prev/next month navigation), then the totals, then day detail. */}
      <AttendanceCalendar
        checkedInDates={[...checkedInDates]}
        records={records.map(r => ({ id: r.id, date: r.date, session: r.session, check_out_time: r.check_out_time, created_at: r.created_at }))}
        statsSlot={statTile}
      />
    </div>
  )
}
