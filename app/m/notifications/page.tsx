import { AlertCircle, Check, Gift, Megaphone } from 'lucide-react'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { getMembershipPageData } from '@/lib/member/member-data'
import { getMemberNotifications } from '@/lib/member/notifications'
import { MarkNotificationsSeen } from '@/components/member/MarkNotificationsSeen'
import { istDateOf, shortDate } from '@/lib/progress/chart'
import type { NoticeKind } from '@/types/notice'
import { Stagger, StaggerItem } from '@/components/ui/motion'
import { PushHeaderButton } from '@/components/member/PushHeaderButton'
import { isPushConfigured, vapidPublicKey } from '@/lib/push/config'
import { cn } from '@/lib/utils'

// The kind word stays visible on every card; the dark circle only adds weight to a closure.
const NOTICE_LABEL: Record<NoticeKind, string> = {
  closure: 'Closure',
  holiday: 'Holiday',
  batch: 'New batch',
  offer: 'Offer',
  info: 'Info',
}

const circle = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full'

export default async function NotificationsPage() {
  const [{ items, failed }, data] = await Promise.all([getMemberNotifications(), getMembershipPageData()])
  const gymName = data?.gym.name
  const pushKey = isPushConfigured() ? vapidPublicKey() : null

  return (
    <>
      <MemberTopBar variant="sub" title="Notifications" backHref="/m/home" backLabel="Back to home" />
      <MemberHero>
        <HeroTitle className="sr-only">Notifications</HeroTitle>
        {pushKey && <PushHeaderButton publicKey={pushKey} />}
      </MemberHero>

      <MemberBody>
        <MarkNotificationsSeen latestAt={items[0]?.at ?? null} />

        {failed && <p className="text-[15px] text-slate-500">Could not load notifications</p>}

        {items.length === 0 ? (
          !failed && <p className="tile p-[18px] text-[15px] leading-[22px] text-slate-500">No notifications yet. Messages from your gym will appear here.</p>
        ) : (
          <Stagger className="flex flex-col gap-3.5">
            {items.map(n => {
              const date = shortDate(istDateOf(n.at))
              const notice = n.kind === 'notice' ? n : null
              const Icon = n.kind === 'notice'
                ? (n.noticeKind === 'offer' ? Gift : Megaphone)
                : (n.approved ? Check : AlertCircle)
              return (
                <StaggerItem key={n.id} className="tile flex gap-3.5 p-4">
                  <span
                    aria-hidden="true"
                    className={cn(
                      circle,
                      notice?.noticeKind === 'closure' ? 'bg-emphasis text-emphasis-fg' : 'bg-slate-100',
                      notice?.noticeKind !== 'closure' && (n.kind !== 'notice' && !n.approved ? 'text-amber-600' : 'text-slate-900'),
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 break-words">
                    <p className="text-sm leading-[19px] text-slate-500">{notice ? NOTICE_LABEL[notice.noticeKind] : 'Payment'}, {date}</p>
                    <h2 className="mt-px text-[17px] font-bold leading-[23px] text-slate-900">{n.title}</h2>
                    <p className={cn('mt-[3px] text-base leading-[22px] text-slate-500', notice && 'whitespace-pre-line')}>{n.body}</p>
                    {notice && gymName && <p className="mt-2 text-[13px] text-slate-500">by {gymName}</p>}
                  </div>
                </StaggerItem>
              )
            })}
          </Stagger>
        )}
      </MemberBody>
    </>
  )
}
