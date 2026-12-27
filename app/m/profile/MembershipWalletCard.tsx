'use client'

import { useState } from 'react'
import Link from 'next/link'
import { QrCode } from 'lucide-react'
import { Sheet } from '@/components/ui/motion'
import MembershipQR from '@/app/m/membership/MembershipQR'
import type { MembershipStatus } from '@/lib/member/member-data'
import { cn } from '@/lib/utils'

interface Props {
  plan: string
  status: MembershipStatus
  endDate: string
  daysLeft: number | null
  memberCode: string
}

/**
 * The top of the membership card on Me. The QR button opens the check-in QR in a sheet, so a member
 * reaches the QR from any tab in two taps (avatar, button) without a separate page.
 */
export function MembershipWalletCard({ plan, status, endDate, daysLeft, memberCode }: Readonly<Props>) {
  const [open, setOpen] = useState(false)

  const left = daysLeft !== null && daysLeft > 0 ? `, ${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : ''
  const validity =
    status === 'expired'
      ? `Expired on ${endDate}`
      : status === 'expiring'
        ? `Expiring soon: ${endDate}${left}`
        : `Valid until ${endDate}`

  return (
    <>
      <div className="flex items-center gap-3.5 p-5">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-5 text-slate-500">Membership</p>
          <p className="truncate text-2xl font-bold leading-[31px] tracking-[-0.01em] text-slate-900">{plan}</p>
          <p
            className={cn(
              'text-[15px] leading-[21px]',
              status === 'expired' ? 'text-red-600' : status === 'expiring' ? 'text-amber-600' : 'text-slate-500',
            )}
          >
            {validity}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Show membership QR"
          className="flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-[20px] bg-emphasis text-emphasis-fg transition-transform active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis"
        >
          <QrCode aria-hidden="true" className="h-7 w-7" />
        </button>
      </div>

      <Sheet open={open} onOpenChange={setOpen} title="Membership QR">
        <MembershipQR memberCode={memberCode} />
        <Link href="/m/membership/renew" className="pill-btn mt-4">
          Renew membership
        </Link>
      </Sheet>
    </>
  )
}
