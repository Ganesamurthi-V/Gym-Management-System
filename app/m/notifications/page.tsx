import { MemberTopBar } from '@/components/member/MemberTopBar'
import { HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { getMemberNotifications } from '@/lib/member/notifications'
import { MarkNotificationsSeen } from '@/components/member/MarkNotificationsSeen'
import { istDateOf, shortDate } from '@/lib/progress/chart'
import type { NoticeKind } from '@/types/notice'
import { PushHeaderButton } from '@/components/member/PushHeaderButton'
import { isPushConfigured, vapidPublicKey } from '@/lib/push/config'
import { todayIST } from '@/lib/utils'
import { NotificationList, type InboxItem } from './NotificationList'

const NOTICE_LABEL: Record<NoticeKind, string> = {
  closure: 'Closure',
  holiday: 'Holiday',
  batch: 'New batch',
  offer: 'Offer',
  info: 'Info',
}

export default async function NotificationsPage() {
  const { items, failed } = await getMemberNotifications()
  const pushKey = isPushConfigured() ? vapidPublicKey() : null
  const today = todayIST()

  const inbox: InboxItem[] = items.map((n) => {
    const day = istDateOf(n.at)
    const date = day === today ? 'today' : shortDate(day)
    const base = { id: n.id, at: n.at, title: n.title, body: n.body }
    return n.kind === 'notice'
      ? { ...base, meta: `${NOTICE_LABEL[n.noticeKind]}, ${date}`, icon: n.noticeKind === 'offer' ? 'offer' : 'notice', closure: n.noticeKind === 'closure' }
      : { ...base, meta: `Payment, ${date}`, icon: n.approved ? 'approved' : 'rejected', closure: false }
  })

  return (
    <>
      <MemberTopBar variant="sub" title="Notifications" backHref="/m/home" backLabel="Back to home" />
      <MemberHero>
        <HeroTitle className="mb-2">From your gym</HeroTitle>
        {pushKey && <PushHeaderButton publicKey={pushKey} />}
      </MemberHero>

      <MemberBody>
        {failed && <p className="text-[15px] text-slate-500">Could not load notifications</p>}

        {inbox.length === 0 ? (
          !failed && <p className="my-10 text-center text-base leading-[22px] text-slate-500">No notifications yet. Messages from your gym will appear here.</p>
        ) : (
          <NotificationList items={inbox} />
        )}

        {/* After the list, so the list reads the old "seen" time first. */}
        <MarkNotificationsSeen latestAt={items[0]?.at ?? null} />
      </MemberBody>
    </>
  )
}
