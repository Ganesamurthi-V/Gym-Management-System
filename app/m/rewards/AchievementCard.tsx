'use client'

import { CalendarDays, Check, CreditCard, Dumbbell, Flame, Lock, Star, Sun, Trophy, type LucideIcon } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'
import { spring } from '@/lib/motion'
import { cn } from '@/lib/utils'
import type { Achievement, AchievementCategory } from '@/lib/member/achievements/types'
import { formatDate } from '@/lib/member/member-utils'

/**
 * One badge: a round emblem (dark when earned, soft with a lock when not),
 * name, description, progress (locked and measurable), rarity and the date the
 * unlock was recorded.
 */

const CATEGORY_ICONS: Record<AchievementCategory, LucideIcon> = {
  attendance: CalendarDays,
  streak: Flame,
  workout: Dumbbell,
  membership: CreditCard,
  xp: Star,
  special: Trophy,
}

const ICON_OVERRIDES: Record<string, LucideIcon> = {
  'att-first-checkin': Check,
  'spc-early-bird': Sun,
}

export default function AchievementCard({
  achievement,
  isNew = false,
}: {
  achievement: Achievement
  /** Unlocked for the first time on this visit. */
  isNew?: boolean
}) {
  const { id, category, unlocked, unlockedAt, rarity, name, description, progress, requirement } = achievement
  const reduce = useReducedMotion()
  const Icon = unlocked ? ICON_OVERRIDES[id] ?? CATEGORY_ICONS[category] : Lock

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

      <span
        aria-hidden="true"
        className={cn(
          'flex h-[68px] w-[68px] shrink-0 items-center justify-center rounded-full',
          // The emblem stays dark in both themes, like the header panel.
          unlocked ? 'bg-hero text-hero-silver shadow-[inset_0_0_0_4px_rgb(var(--c-hero)),inset_0_0_0_5px_#55595F]' : 'bg-slate-100 text-slate-600',
        )}
      >
        <Icon className="h-[26px] w-[26px]" strokeWidth={1.75} />
      </span>

      <p className="mt-2.5 max-w-full break-words text-base font-bold leading-[21px] text-slate-900">{name}</p>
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
              animate={{ scaleX: progressPct / 100 }}
              transition={reduce ? { duration: 0 } : spring}
            />
          </div>
        </div>
      )}

      <span className="mt-auto pt-2 text-[13px] font-medium capitalize text-slate-500">{rarity}</span>
    </motion.div>
  )
}
