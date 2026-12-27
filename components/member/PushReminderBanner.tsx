'use client'

import { useEffect, useState } from 'react'
import { Bell } from 'lucide-react'
import { usePushState } from '@/lib/push/usePushState'
import { markDismissed, readReminderMeta, shouldShowPushReminder, type ReminderVariant } from '@/lib/push/reminder'
import { pushHelpText } from './PushPrompt'

/** Compact reminder on /m/home. Shown after 3 visits, at most once a week after "Not now". */
export function PushReminderBanner({ publicKey }: { publicKey: string }) {
  const { state, busy, error, enable } = usePushState(publicKey)
  const [hidden, setHidden] = useState(false)
  const [variant, setVariant] = useState<ReminderVariant | null>(null)

  useEffect(() => {
    if (state === null) return
    const { visits, lastDismissedAt } = readReminderMeta()
    setVariant(shouldShowPushReminder({ state, visits, lastDismissedAt, now: Date.now() }))
  }, [state])

  if (hidden || variant === null || state === 'on') return null

  return (
    <div className="tile flex items-start gap-3 p-[18px]">
      <Bell aria-hidden="true" className="mt-0.5 h-[22px] w-[22px] shrink-0 text-slate-600" />
      <div className="min-w-0 flex-1">
        <p className="text-base leading-[22px] text-slate-900">
          {variant === 'enable'
            ? 'Never miss a gym notice or payment update. Turn on notifications.'
            : pushHelpText(variant === 'denied-help' ? 'denied' : 'ios-needs-install')}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {variant === 'enable' && (
            <button
              type="button"
              onClick={enable}
              disabled={busy}
              aria-busy={busy}
              className="inline-flex min-h-[44px] items-center rounded-full bg-emphasis px-[22px] text-base font-bold text-emphasis-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis disabled:opacity-60"
            >
              {busy ? 'Please wait' : 'Enable'}
            </button>
          )}
          <button
            type="button"
            onClick={() => { markDismissed(); setHidden(true) }}
            className="inline-flex min-h-[44px] items-center rounded-full px-4 text-base font-semibold text-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis"
          >
            Not now
          </button>
        </div>
        {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
      </div>
    </div>
  )
}
