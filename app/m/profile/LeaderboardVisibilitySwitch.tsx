'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { motion, useReducedMotion } from 'framer-motion'
import { spring } from '@/lib/motion'
import toast from 'react-hot-toast'
import { setLeaderboardVisibility } from './actions'

/**
 * "Show me on the gym leaderboard" switch.
 *
 * Optimistic: the switch moves on tap and rolls back with a toast if the save
 * fails, because on 4G the round trip is long enough that a switch which waits
 * looks broken and gets tapped twice.
 */
export function LeaderboardVisibilitySwitch({ initialVisible }: { initialVisible: boolean }) {
  const router = useRouter()
  const reduce = useReducedMotion()
  const [visible, setVisible] = useState(initialVisible)
  const [saving, setSaving] = useState(false)
  // A ref as well as state: two taps in the same frame both see `saving` as false.
  const savingRef = useRef(false)

  // The server value can change under us (background refresh, another device).
  // Adopt it, except mid-save, where it would undo the optimistic state.
  useEffect(() => {
    if (!savingRef.current) setVisible(initialVisible)
  }, [initialVisible])

  async function toggle() {
    if (savingRef.current) return
    const previous = visible
    const next = !previous

    savingRef.current = true
    setSaving(true)
    setVisible(next)

    try {
      const result = await setLeaderboardVisibility(next)
      if (!result.success) throw new Error(result.error)

      setVisible(result.visible)
      toast.success(result.visible ? 'You are shown on the leaderboard' : 'You are hidden from the leaderboard')
      // The Router Cache keeps other tabs' payloads for up to 180 s; without
      // this the leaderboard would keep showing the old "hidden" state.
      router.refresh()
    } catch (err) {
      setVisible(previous)
      toast.error(err instanceof Error && err.message ? err.message : 'Could not save. Please try again.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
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
