import type { MembershipStatus } from '@/lib/member/member-data'
import { cn } from '@/lib/utils'

interface Props {
  plan: string
  status: MembershipStatus
  endDate: string
  daysLeft: number | null
}

/** Plan name and validity, at the top of the membership block on Account. */
export function MembershipWalletCard({ plan, status, endDate, daysLeft }: Readonly<Props>) {
  const left = daysLeft !== null && daysLeft > 0 ? `, ${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : ''
  const validity =
    status === 'expired'
      ? `Expired on ${endDate}`
      : status === 'expiring'
        ? `Expiring soon: ${endDate}${left}`
        : `Valid until ${endDate}`

  return (
    <div>
      <p className="break-words text-[22px] font-bold leading-7 text-slate-900">{plan}</p>
      <p
        className={cn(
          'text-base leading-[22px]',
          status === 'expired' ? 'text-red-600' : status === 'expiring' ? 'text-amber-600' : 'text-slate-500',
        )}
      >
        {validity}
      </p>
    </div>
  )
}
