'use client'

import { useEffect } from 'react'
import { RotateCw } from 'lucide-react'

export default function MemberError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[member-app] page error:', error.message)
  }, [error])

  return (
    <div className="mx-auto flex min-h-[80dvh] w-full max-w-lg flex-col items-center justify-center px-8 py-8 text-center">
      <span className="flex h-[84px] w-[84px] items-center justify-center rounded-full bg-hero text-hero-silver">
        <RotateCw aria-hidden="true" className="h-9 w-9" strokeWidth={1.75} />
      </span>
      <h1 className="mt-[22px] text-[26px] font-semibold leading-8 tracking-[-0.015em] text-slate-900">This page did not load</h1>
      <p className="mb-6 mt-2 text-[17px] leading-[25px] text-slate-500">Check your internet connection, then try again.</p>
      <button type="button" onClick={reset} className="pill-btn">Try again</button>
    </div>
  )
}
