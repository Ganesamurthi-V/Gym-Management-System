'use client'

import { motion, useReducedMotion } from 'framer-motion'
import { barFill, spring } from '@/lib/motion'
import type { Achievement } from '@/lib/member/achievements/types'
import { formatDate } from '@/lib/member/member-utils'
import { AchievementBadge } from './AchievementBadge'

/**
 * One badge: its medal (charcoal when earned, soft grey when not), name,
 * description, progress (locked and measurable) and the date the unlock was
 * recorded. The medal's shape shows the rarity.
 */

export default function AchievementCard({
  achievement,
  isNew = false,
}: {
  achievement: Achievement
  /** Unlocked for the first time on this visit. */
  isNew?: boolean
}) {
  const { id, unlocked, unlockedAt, rarity, name, description, progress, requirement } = achievement
  const reduce = useReducedMotion()

  const showProgress = !unlocked && progress !== undefined && requirement > 0
  const progressPct = showProgress ? Math.min(100, Math.round((progress! / requirement) * 100)) : 0

  return (
    <motion.div
      // Earned badges pop in once with a spring; locked ones just sit there.
      initial={unlocked && !reduce ? { scale: 0.85, opacity: 0 } : false}
      animate={{ scale: 1, opacity: 1 }}
      transition={spring}
      className="relative flex h-full flex-col items-center text-center"
      role="article"
      aria-label={`${name}. ${isNew ? 'Newly earned' : unlocked ? 'Earned' : 'Locked'}. ${rarity} rarity.`}
    >
      {/* New-unlock marker */}
      {isNew && (
        <span className="absolute right-0 top-0 rounded-lg bg-emerald-50 px-2 py-0.5 text-[13px] font-bold text-emerald-700">
          New
        </span>
      )}

      <span aria-hidden="true" className="shrink-0">
        <AchievementBadge id={id} rarity={rarity} locked={!unlocked} className="h-[76px] w-[76px]" />
      </span>

      <p className="mt-2 max-w-full break-words text-base font-bold leading-[21px] text-slate-900">{name}</p>
      <p className="max-w-full break-words text-sm leading-[19px] text-slate-500">{description}</p>

      {/* Recorded unlocks are permanent, so the date is what tells a member "you
          still have this" when the progress it was earned with (e.g. a streak)
          has since reset. */}
      {unlocked && unlockedAt && (
        <p className="text-sm leading-[19px] text-slate-500">Earned {formatDate(unlockedAt)}</p>
      )}

      {/* Progress bar (locked + measurable) */}
      {showProgress && (
        <div className="mt-1.5 flex w-full flex-col items-center">
          <div className="h-1.5 w-4/5 overflow-hidden rounded-full bg-slate-100">
            <motion.div
              className="h-full origin-left rounded-full bg-emphasis"
              initial={{ scaleX: reduce ? progressPct / 100 : 0 }}
              // Most badges are below the fold: fill when the bar is scrolled into view, not unseen on load.
              whileInView={{ scaleX: progressPct / 100 }}
              viewport={{ once: true }}
              transition={reduce ? { duration: 0 } : barFill}
            />
          </div>
          <p className="mt-0.5 text-sm leading-[19px] tabular-nums text-slate-500">
            {progress} of {requirement}
          </p>
        </div>
      )}
    </motion.div>
  )
}
