'use client'

import { motion, useReducedMotion } from 'framer-motion'
import { spring } from '@/lib/motion'
import { usePushState } from '@/lib/push/usePushState'
import { cn } from '@/lib/utils'

const STATE_TEXT = {
  on: 'On',
  off: 'Off',
  denied: 'Blocked in your browser settings',
  'ios-needs-install': 'Add GymFlow to your Home Screen first',
} as const

/** Me > Preferences row (sits in a divided list). The position follows the re-read device state, so a refused permission snaps back. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const { state, busy, error, enable, disable } = usePushState(publicKey)
  const reduce = useReducedMotion()
  if (state === null || state === 'unsupported') return null

  const on = state === 'on'
  const locked = state === 'denied' || state === 'ios-needs-install'

  return (
    <div className="py-2.5">
      <div className="flex min-h-[44px] items-center gap-3">
        <div className="min-w-0 flex-1">
          <p id="push-toggle-label" className="text-base font-semibold leading-[22px] text-slate-900">Notifications on this phone</p>
          <p id="push-toggle-hint" className="text-sm leading-[19px] text-slate-500">{busy ? 'Please wait' : STATE_TEXT[state]}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="push-toggle-label"
          aria-describedby="push-toggle-hint"
          aria-busy={busy}
          disabled={busy || locked}
          onClick={() => (on ? disable() : enable())}
          className="tap-target flex min-h-[44px] shrink-0 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-emphasis disabled:opacity-50"
        >
          <span className={cn('relative inline-flex h-8 w-[52px] items-center rounded-full transition-colors', on ? 'bg-emphasis' : 'bg-slate-300')}>
            <motion.span className={cn('inline-block h-[26px] w-[26px] rounded-full shadow', on ? 'bg-emphasis-fg' : 'bg-[#FFFFFF]')} initial={false} animate={{ x: on ? 23 : 3 }} transition={reduce ? { duration: 0 } : spring} />
          </span>
        </button>
      </div>
      {error && <p role="alert" className="animate-soft-fade mt-2 text-sm text-red-600">{error}</p>}
    </div>
  )
}
