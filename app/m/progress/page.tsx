import { getBodyLogs, getBodyProfile } from '@/lib/member/progress-data'
import { getProgressPageData } from '@/lib/member/member-data'
import { getMemberNotifications } from '@/lib/member/notifications'
import { startPageTimer } from '@/lib/perf'
import { visitSummary } from '@/lib/progress/visits'
import { todayIST } from '@/lib/utils'
import { ProgressClient } from './ProgressClient'

// Dynamic via the auth cookie; see the note in home/page.tsx on why a
// route-level `revalidate` cannot be used for per-user pages.

export default async function ProgressPage() {
  const done = startPageTimer('progress')

  // member + gym + memberships + attendance and the body data all in parallel (one round trip).
  // getBodyLogs/getBodyProfile throw on a failed query on purpose: an error must not render as "no entries".
  const [data, bodyLogs, profile, notifications] = await Promise.all([
    getProgressPageData(), getBodyLogs(), getBodyProfile(), getMemberNotifications(),
  ])
  done()
  if (!data) {
    // Null also means a plan-blocked member: render nothing; the layout shows the notice.
    return null
  }

  const today = todayIST()
  const visits = visitSummary(data.attendance.checkedInDates, today)

  return <ProgressClient logs={bodyLogs} profile={profile} today={today} memberName={data.member.name} visits={visits} latestNoticeAt={notifications.items[0]?.at ?? null} />
}
