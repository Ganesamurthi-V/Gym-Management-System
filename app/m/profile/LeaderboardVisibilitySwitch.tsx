'use client'

import { Trophy } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'
import { spring } from '@/lib/motion'
import toast from 'react-hot-toast'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { unwrapAction } from '@/lib/optimistic/errors'
import { setLeaderboardVisibility } from './actions'

/**
 * "Show me on the gym leaderboard" switch.
 *
 * Optimistic: the switch moves on tap and rolls back with a toast if the save
 * fails, because on 4G the round trip is long enough that a switch which waits
 * looks broken and gets tapped twice.
 */
export function LeaderboardVisibilitySwitch({ initialVisible }: { initialVisible: boolean }) {
  const reduce = useReducedMotion()
  const { value: visible, mutate, isPending } = useOptimistic(initialVisible)
  const saving = isPending('visibility')

  function toggle() {
    const next = !visible
    // The hook refreshes afterwards: the Router Cache would keep showing the old state for 180 s.
    void mutate({
      key: 'visibility',
      apply: () => next,
      serverAction: true,
      commit: async () => unwrapAction(await setLeaderboardVisibility(next)),
      confirm: (result) => () => (result.success ? result.visible : next),
      onSuccess: () => { toast.success(next ? 'You are shown on the leaderboard' : 'You are hidden from the leaderboard') },
    })
  }

  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
        <Trophy aria-hidden="true" className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p id="leaderboard-visibility-label" className="text-sm font-semibold text-slate-800">
          Show me on the gym leaderboard
        </p>
        <p id="leaderboard-visibility-hint" className="mt-0.5 text-xs leading-relaxed text-slate-500">
          {visible
            ? 'Other members see your first name and initial with your rank.'
            : 'You are hidden from other members. You can still see your own rank.'}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={visible}
        aria-labelledby="leaderboard-visibility-label"
        aria-describedby="leaderboard-visibility-hint"
        aria-busy={saving}
        onClick={toggle}
        // 44px tap target around a 24px-high track.
        className="tap-target -my-2 -mr-2 flex shrink-0 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <span
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
            visible ? 'bg-brand-500' : 'bg-slate-300'
          }`}
        >
          {/* `bg-white` on purpose: the knob sits on a filled control and must not flip in dark mode. */}
          <motion.span
            className="inline-block h-4 w-4 rounded-full bg-white shadow"
            initial={false}
            animate={{ x: visible ? 24 : 4 }}
            transition={reduce ? { duration: 0 } : spring}
          />
        </span>
      </button>
    </div>
  )
}
