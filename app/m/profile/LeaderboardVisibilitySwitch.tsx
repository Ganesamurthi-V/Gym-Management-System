'use client'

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
    <div className="flex min-h-[64px] items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p id="leaderboard-visibility-label" className="text-base font-semibold leading-[22px] text-slate-900">
          Show me on the gym leaderboard
        </p>
        <p id="leaderboard-visibility-hint" className="text-sm leading-[19px] text-slate-500">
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
        // 44px tap target around a 32px-high track.
        className="tap-target flex min-h-[44px] shrink-0 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-emphasis"
      >
        <span
          className={`relative inline-flex h-8 w-[52px] items-center rounded-full transition-colors ${
            visible ? 'bg-emphasis' : 'bg-slate-300'
          }`}
        >
          {/* The knob takes the fill's label colour when on: in dark mode the track is near-white. */}
          <motion.span
            className={`inline-block h-[26px] w-[26px] rounded-full shadow ${visible ? 'bg-emphasis-fg' : 'bg-[#FFFFFF]'}`}
            initial={false}
            animate={{ x: visible ? 23 : 3 }}
            transition={reduce ? { duration: 0 } : spring}
          />
        </span>
      </button>
    </div>
  )
}
