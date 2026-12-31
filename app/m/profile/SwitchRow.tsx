'use client'

import { useId } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { spring } from '@/lib/motion'
import { cn } from '@/lib/utils'

/**
 * One settings line with a switch. The whole row is a `<label>`, so a tap anywhere on it presses the switch.
 * The colours are literal on purpose: the white knob has to stand out in both themes.
 */
export function SwitchRow({ title, hint, checked, busy = false, disabled = false, onToggle }: Readonly<{
  title: string
  hint?: string
  checked: boolean
  busy?: boolean
  disabled?: boolean
  onToggle: () => void
}>) {
  const id = useId()
  const reduce = useReducedMotion()
  return (
    <label className={cn('flex min-h-[58px] items-center justify-between gap-3 py-2', !disabled && 'cursor-pointer')}>
      <span className="min-w-0">
        <span id={`${id}-title`} className="block text-base font-semibold leading-[22px] text-slate-900">{title}</span>
        {hint && <span id={`${id}-hint`} className="block text-sm leading-[19px] text-slate-500">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-title`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        aria-busy={busy}
        disabled={disabled}
        onClick={onToggle}
        className={cn(
          'relative h-8 w-14 shrink-0 rounded-2xl transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis disabled:opacity-50',
          checked ? 'bg-[#0B6E4F]' : 'bg-[#7C828B]',
        )}
      >
        <motion.span
          aria-hidden="true"
          className="absolute left-0 top-[3px] h-[26px] w-[26px] rounded-full bg-[#FFFFFF] shadow"
          initial={false}
          animate={{ x: checked ? 27 : 3 }}
          transition={reduce ? { duration: 0 } : spring}
        />
      </button>
    </label>
  )
}
