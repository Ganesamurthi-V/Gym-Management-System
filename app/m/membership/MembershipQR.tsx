'use client'

import { useEffect, useRef } from 'react'

interface Props {
  memberCode: string
}

/**
 * Compact QR block shown in the sheet on Me so a member can
 * check in without navigating to the full card. Reuses the same `qrcode`
 * library and encoding (the raw member code) as MembershipCardClient, loaded
 * lazily so it stays out of the initial bundle.
 */
export default function MembershipQR({ memberCode }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    import('qrcode').then((QRCode) => {
      QRCode.toCanvas(canvas, memberCode, {
        width: 200,
        margin: 2,
        color: { dark: '#17181A', light: '#FFFFFF' },
      }).catch(() => {})
    })
  }, [memberCode])

  return (
    <section className="flex flex-col items-center text-center">
      <p className="mb-4 text-base text-slate-500">Show this at the gym entrance</p>
      {/* Literal white plate keeps the QR scannable in dark mode, where the
          sheet surface is near-black. */}
      <div className="max-w-full rounded-2xl bg-white p-2">
        <canvas ref={canvasRef} className="!h-auto max-w-full" />
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-[0.04em] text-slate-900">{memberCode}</p>
    </section>
  )
}
