'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { motion, useReducedMotion } from 'framer-motion'
import { Check } from 'lucide-react'
import { barFill } from '@/lib/motion'
import { DialRing } from '@/components/member/DialRing'
import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { formatDuration } from '@/lib/progress/chart'
import { normaliseExerciseName, type LastWeights } from '@/types/progress'
import { unsentKeptText } from './outbox'

// ─── Types (mirrored from WorkoutSession) ────────────────────────────────────

interface ExerciseSet {
  exerciseName?: string
  reps?: string
  weight?: string
  rest?: string
}

interface SessionExercise {
  id: string
  name: string
  target: string
  type: string
  notes: string
  sets: ExerciseSet[]
}

interface SetLog {
  planned: ExerciseSet
  completed: boolean
  completedAt: number | null
  actualWeight: string
  actualReps?: number
}

interface ExerciseLog {
  exercise: SessionExercise
  sets: SetLog[]
  startedAt: number | null
  finishedAt: number | null
}

export type SaveState = 'saving' | 'saved' | 'error'

/** Full names for the schedule's day keys. */
export const DAY_NAMES: Record<string, string> = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday',
}

interface Props {
  programName: string
  dayLabel: string
  log: ExerciseLog[]
  /** Weights from the workouts before this one, to show what went up. */
  lastWeights: LastWeights
  totalElapsedMs: number
  saveState: SaveState
  onRetrySave: () => void
  onDone: () => void
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function Stat({ value, label }: Readonly<{ value: string; label: string }>) {
  return (
    <div className="min-w-0 border-l border-surface-border px-3 first:border-l-0 first:pl-0 last:pr-0 xs:px-4">
      <p className="whitespace-nowrap text-[19px] font-bold leading-[26px] tabular-nums text-slate-900 xs:text-[21px]">{value}</p>
      <p className="text-[15px] leading-5 text-slate-500">{label}</p>
    </div>
  )
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function WorkoutComplete({ programName, dayLabel, log, lastWeights, totalElapsedMs, saveState, onRetrySave, onDone }: Props) {
  const reduce = useReducedMotion()
  const stats = useMemo(() => {
    let totalSets = 0
    let completedSets = 0
    let totalVolume = 0
    let totalReps = 0
    const ups: { name: string; was: number; now: number }[] = []
    const times: { name: string; seconds: number }[] = []
    for (const ex of log) {
      let top = 0
      let done = 0
      for (const set of ex.sets) {
        totalSets++
        if (!set.completed) continue
        done++
        // Total volume: reps × weight actually entered; planned weight only when none was entered
        const reps = set.actualReps ?? (parseInt(set.planned.reps ?? '0', 10) || 0)
        const entered = parseFloat(set.actualWeight.replace(',', '.'))
        const weight = Number.isFinite(entered) ? entered : parseFloat(set.planned.weight ?? '0') || 0
        totalReps += reps
        totalVolume += reps * weight
        if (Number.isFinite(entered)) top = Math.max(top, entered)
      }
      completedSets += done
      if (done === 0) continue
      if (ex.startedAt && ex.finishedAt) times.push({ name: ex.exercise.name, seconds: (ex.finishedAt - ex.startedAt) / 1000 })
      // Heaviest set today against the heaviest the last time this exercise was done.
      const before = (lastWeights[normaliseExerciseName(ex.exercise.name)] ?? []).filter((w): w is number => w != null)
      if (before.length > 0 && top > Math.max(...before)) ups.push({ name: ex.exercise.name, was: Math.max(...before), now: top })
    }
    return { totalSets, completedSets, totalVolume, totalReps, ups, times }
  }, [log, lastWeights])

  // Find the max duration for the bar chart scaling
  const maxSeconds = Math.max(...stats.times.map(e => e.seconds), 1)

  return (
    <div data-workout-done className="flex flex-1 flex-col bg-surface-card">

      {/* Ring fills to sets done, check pops in with a spring */}
      <MemberHero className="[@media(max-height:500px)]:pb-10">
        <div className="flex flex-col items-center pt-5 text-center [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:flex-wrap [@media(max-height:500px)]:justify-center [@media(max-height:500px)]:gap-x-4 [@media(max-height:500px)]:pt-3">
          <DialRing
            value={stats.totalSets > 0 ? stats.completedSets / stats.totalSets : 0}
            size={108}
            className="[@media(max-height:500px)]:!w-[80px]"
            label={`${stats.completedSets} of ${stats.totalSets} sets done`}
          >
            <motion.span
              initial={{ scale: reduce ? 1 : 0.3, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 22, delay: reduce ? 0 : 0.25 }}
              className="flex"
            >
              <Check aria-hidden="true" className="h-12 w-12 [@media(max-height:500px)]:h-9 [@media(max-height:500px)]:w-9" strokeWidth={2.5} />
            </motion.span>
          </DialRing>
          <div className="min-w-0 max-w-full">
            <h2 className="mt-3.5 text-[30px] font-bold leading-9 tracking-[-0.015em] [@media(max-height:500px)]:mt-0">
              {stats.completedSets < stats.totalSets ? 'Workout finished' : 'Workout complete'}
            </h2>
            <p className="mt-0.5 break-words text-base leading-[22px] text-hero-muted">
              {programName}, {DAY_NAMES[dayLabel] ?? dayLabel}
            </p>
          </div>
        </div>
      </MemberHero>

      <MemberBody className="flex-1">
        <div className="divide-y divide-surface-border [&>*]:py-4 [&>*:first-child]:pt-0">
          {stats.ups.length > 0 && (
            <section>
              <p className="text-slate-500">Better than last time</p>
              <h3 className="text-[32px] font-bold leading-10 tracking-[-0.02em] text-slate-900">
                {stats.ups.length} {stats.ups.length === 1 ? 'exercise' : 'exercises'} up
              </h3>
              {stats.ups.map((u, i) => (
                <p key={i} className="mt-1.5 flex justify-between gap-3 font-semibold text-slate-900">
                  <span className="min-w-0 break-words">{u.name}</span>
                  <span className="shrink-0 font-bold text-emerald-700">{u.was} → {u.now} kg</span>
                </p>
              ))}
            </section>
          )}

          <div className="grid grid-cols-3">
            <Stat value={formatDuration(totalElapsedMs / 1000)} label="Duration" />
            <Stat value={`${stats.completedSets}/${stats.totalSets}`} label="Sets done" />
            {stats.totalVolume > 0
              ? <Stat value={Math.round(stats.totalVolume).toLocaleString('en-IN')} label="kg lifted" />
              : <Stat value={String(stats.totalReps)} label="Total reps" />}
          </div>

          {/* Time per exercise (horizontal bars) */}
          {stats.times.length > 0 && (
            <section>
              <h3 className="text-[19px] font-bold leading-[26px] text-slate-900">Time per exercise</h3>
              <div className="mt-2 space-y-1.5">
                {stats.times.map((ex, i) => {
                  const pct = Math.max(8, (ex.seconds / maxSeconds) * 100)
                  return (
                    <div key={i}>
                      <div className="flex items-center justify-between gap-3 text-[15px] font-semibold text-slate-900">
                        <p className="min-w-0 truncate">{ex.name}</p>
                        <p className="shrink-0">{formatDuration(ex.seconds)}</p>
                      </div>
                      <div className="mt-[3px] h-[7px] w-full overflow-hidden rounded-full bg-slate-100">
                        {/* Full-width bar scaled with a transform (no width animation) */}
                        <motion.div
                          className="h-full origin-left rounded-full bg-emphasis"
                          initial={{ scaleX: reduce ? pct / 100 : 0 }}
                          whileInView={{ scaleX: pct / 100 }}
                          viewport={{ once: true }}
                          transition={reduce ? { duration: 0 } : { ...barFill, delay: 0.2 + i * 0.05 }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )}
        </div>

        {/* Save status and Done, always in view (no bottom nav under this overlay). The status never blocks the summary. */}
        <div className="sticky bottom-0 -mb-2 mt-auto bg-surface-card pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] pt-2 [@media(max-height:500px)]:pb-2">
          <p className={`mb-2 text-center text-[15px] font-semibold leading-[21px] ${saveState === 'saved' ? 'text-emerald-700' : 'text-slate-500'}`} role={saveState === 'error' ? 'alert' : 'status'}>
            {saveState === 'saving' && 'Saving...'}
            {saveState === 'saved' && (
              <>
                <Check aria-hidden="true" className="mr-1.5 inline h-[18px] w-[18px] align-[-3px]" strokeWidth={3} />
                Saved to your history. <Link href="/m/progress/workouts" className="font-bold underline">View</Link>
              </>
            )}
            {saveState === 'error' && (
              <>
                <span className="text-red-600">Could not save. {unsentKeptText()}</span>{' '}
                <button type="button" onClick={onRetrySave} className="min-h-11 px-3 font-bold text-slate-900 underline">
                  Retry
                </button>
              </>
            )}
          </p>
          <button type="button" onClick={onDone} className="pill-btn">
            Done
          </button>
        </div>
      </MemberBody>
    </div>
  )
}
