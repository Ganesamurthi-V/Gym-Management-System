'use client'

import { Lock } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'
import { barFill, spring } from '@/lib/motion'
import { cn } from '@/lib/utils'
import type { Achievement } from '@/lib/member/achievements/types'
import { formatDate } from '@/lib/member/member-utils'
import { AchievementBadge } from './AchievementBadge'

/**
 * One badge: its medal (charcoal when earned, soft grey with a lock when not),
 * name, description, progress (locked and measurable), rarity and the date the
 * unlock was recorded.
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
      className={cn('tile relative flex h-full flex-col items-center px-2.5 pb-3.5 pt-4 text-center', isNew && 'ring-2 ring-emphasis')}
      role="article"
      aria-label={`${name}. ${isNew ? 'Newly earned' : unlocked ? 'Earned' : 'Locked'}. ${rarity} rarity.`}
    >
      {/* New-unlock marker */}
      {isNew && (
        <span className="absolute right-2.5 top-2.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[13px] font-bold text-emerald-700">
          New
        </span>
      )}

      <span aria-hidden="true" className="relative shrink-0">
        <AchievementBadge id={id} rarity={rarity} locked={!unlocked} className="h-[88px] w-[88px]" />
        {!unlocked && (
          <span className="absolute bottom-0.5 right-0 flex h-[26px] w-[26px] items-center justify-center rounded-full border border-surface-border bg-surface-card text-slate-600">
            <Lock className="h-[13px] w-[13px]" strokeWidth={2.4} />
          </span>
        )}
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
        <div className="mt-2 w-full">
          <p className="mb-1.5 text-[13px] font-semibold tabular-nums text-slate-900">
            {progress} of {requirement}
          </p>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <motion.div
              className="h-full origin-left rounded-full bg-emphasis"
              initial={{ scaleX: reduce ? progressPct / 100 : 0 }}
              // Most badges are below the fold: fill when the bar is scrolled into view, not unseen on load.
              whileInView={{ scaleX: progressPct / 100 }}
              viewport={{ once: true }}
              transition={reduce ? { duration: 0 } : barFill}
            />
          </div>
        </div>
      )}

      <span className="mt-auto pt-2 text-[13px] font-medium capitalize text-slate-500">{rarity}</span>
    </motion.div>
  )
}
