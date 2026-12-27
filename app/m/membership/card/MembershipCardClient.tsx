'use client'

import { useEffect, useRef } from 'react'
import type { MembershipStatus } from '@/lib/member/member-data'
import { formatPlan } from '@/lib/member/member-utils'
import { DetailRows } from '@/components/member/Rows'

interface Props {
  memberName: string
  memberCode: string
  plan: string | null
  endDate: string | null
  status: MembershipStatus
  daysLeft: number | null
}

const STATUS_LABEL: Record<MembershipStatus, string> = {
  active:   'Active',
  expiring: 'Expiring soon',
  expired:  'Expired',
  none:     'No plan',
}

const STATUS_COLOURS: Record<MembershipStatus, string> = {
  active:   'text-slate-900',
  expiring: 'text-amber-600',
  expired:  'text-red-600',
  none:     'text-slate-500',
}

export default function MembershipCardClient({ memberName, memberCode, plan, endDate, status, daysLeft }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  // Generate QR code from member code using the qrcode library loaded lazily
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    import('qrcode').then((QRCode) => {
      QRCode.toCanvas(canvas, memberCode, {
        // Drawn large and scaled down by CSS, so it stays sharp at any screen size.
        width: 720,
        margin: 2,
        color: { dark: '#17181A', light: '#FFFFFF' },
      }).catch(() => {})
    })
  }, [memberCode])

  const left = status !== 'expired' && daysLeft !== null && daysLeft > 0 ? `, ${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : ''

  return (
    <>
      <div className="tile-float flex flex-col items-center px-3 py-6 text-center [@media(max-height:500px)]:py-2 md:[@media(max-height:500px)]:flex-row md:[@media(max-height:500px)]:gap-4">
        {/* Literal white plate keeps the QR scannable in dark mode. */}
        {/* Sized from the screen height, so the desk can scan the whole code without scrolling past the menu. */}
        <div className="w-[min(100%,calc(100dvh-300px),420px)] min-w-[180px] shrink-0 rounded-2xl bg-white p-2 [@media(max-height:500px)]:w-[min(calc(100dvh-190px),320px)]">
          <canvas ref={canvasRef} className="aspect-square !h-auto !w-full" />
        </div>
        <div className="max-w-full md:[@media(max-height:500px)]:w-40">
          <p className="mt-3 text-2xl font-semibold tracking-[0.04em] text-slate-900">{memberCode}</p>
          <p className="max-w-full break-words text-base text-slate-500">{memberName}</p>
        </div>
      </div>

      <div className="tile px-[18px] py-1">
        <DetailRows
          rows={[
            ...(plan ? [{ label: 'Plan', value: formatPlan(plan) }] : []),
            ...(endDate ? [{ label: status === 'expired' ? 'Expired on' : 'Valid until', value: endDate }] : []),
            {
              label: 'Status',
              value: <span className={STATUS_COLOURS[status]}>{STATUS_LABEL[status] + left}</span>,
            },
          ]}
        />
      </div>
    </>
  )
}
