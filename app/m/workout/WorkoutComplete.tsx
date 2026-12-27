'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { motion, useReducedMotion } from 'framer-motion'
import { Check } from 'lucide-react'
import { barFill } from '@/lib/motion'
import { CountUp, Stagger, StaggerItem } from '@/components/ui/motion'
import { DialRing } from '@/components/member/DialRing'
import { MemberBody, MemberHero } from '@/components/member/MemberHero'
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
  totalElapsedMs: number
  saveState: SaveState
  onRetrySave: () => void
  onDone: () => void
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60)
    const rmins = mins % 60
    return `${hrs}h ${rmins}m`
  }
  return `${mins}m ${secs}s`
}

function formatMins(ms: number): string {
  return `${Math.round(ms / 60000)} min`
}

function Stat({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <StaggerItem>
      <div className="min-w-0 px-[18px] py-4">
        <p className="text-[28px] font-semibold leading-[34px] tracking-tight tabular-nums text-slate-900">{children}</p>
        <p className="text-[15px] leading-5 text-slate-500">{label}</p>
      </div>
    </StaggerItem>
  )
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function WorkoutComplete({ programName, dayLabel, log, totalElapsedMs, saveState, onRetrySave, onDone }: Props) {
  const reduce = useReducedMotion()
  const stats = useMemo(() => {
    const totalExercises = log.length
    const totalSets = log.reduce((s, ex) => s + ex.sets.length, 0)
    const completedSets = log.reduce((s, ex) => s + ex.sets.filter(st => st.completed).length, 0)

    // Total volume: reps × weight actually entered; planned weight only when none was entered
    let totalVolume = 0
    let totalReps = 0
    for (const ex of log) {
      for (const set of ex.sets) {
        if (!set.completed) continue
        const reps = parseInt(set.planned.reps ?? '0', 10) || 0
        const entered = parseFloat(set.actualWeight.replace(',', '.'))
        const weight = Number.isFinite(entered) ? entered : parseFloat(set.planned.weight ?? '0') || 0
        totalReps += reps
        totalVolume += reps * weight
      }
    }

    // Per-exercise time breakdown for the chart
    const exerciseTimes: { name: string; durationMs: number; target: string }[] = []
    for (const ex of log) {
      if (ex.startedAt && ex.finishedAt) {
        exerciseTimes.push({
          name: ex.exercise.name,
          durationMs: ex.finishedAt - ex.startedAt,
          target: ex.exercise.target,
        })
      }
    }

    // Fastest and slowest exercise
    const sorted = [...exerciseTimes].sort((a, b) => a.durationMs - b.durationMs)
    const fastest = sorted[0] ?? null
    const slowest = sorted[sorted.length - 1] ?? null

    return {
      totalExercises,
      totalSets,
      completedSets,
      totalReps,
      totalVolume,
      exerciseTimes,
      fastest,
      slowest,
    }
  }, [log])

  // Find the max duration for the bar chart scaling
  const maxDuration = Math.max(...stats.exerciseTimes.map(e => e.durationMs), 1)

  // Target muscle group breakdown
  const targetBreakdown = useMemo(() => {
    const map = new Map<string, number>()
    for (const ex of log) {
      const target = ex.exercise.target || 'Other'
      map.set(target, (map.get(target) ?? 0) + ex.sets.filter(s => s.completed).length)
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, sets]) => ({ name, sets }))
  }, [log])

  return (
    <div data-workout-done className="flex flex-1 flex-col bg-surface-secondary">

      {/* Ring fills to sets done, check pops in with a spring */}
      <MemberHero overlap className="[@media(max-height:500px)]:pb-14">
        <div className="flex flex-col items-center pt-[34px] text-center [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:flex-wrap [@media(max-height:500px)]:justify-center [@media(max-height:500px)]:gap-x-4 [@media(max-height:500px)]:pt-3">
          <DialRing
            value={stats.totalSets > 0 ? stats.completedSets / stats.totalSets : 0}
            size={148}
            className="[@media(max-height:500px)]:!w-[96px]"
            label={`${stats.completedSets} of ${stats.totalSets} sets done`}
          >
            <motion.span
              initial={{ scale: reduce ? 1 : 0.3, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 22, delay: reduce ? 0 : 0.25 }}
              className="flex"
            >
              <Check aria-hidden="true" className="h-12 w-12" strokeWidth={2.5} />
            </motion.span>
          </DialRing>
          <div className="min-w-0 max-w-full">
            <h2 className="mt-[18px] text-[30px] font-semibold leading-9 tracking-[-0.015em] [@media(max-height:500px)]:mt-0">Workout complete</h2>
            <p className="mt-0.5 break-words text-base leading-[22px] text-hero-muted">
              {programName}, {DAY_NAMES[dayLabel] ?? dayLabel}
            </p>
          </div>
        </div>
      </MemberHero>

      <MemberBody overlap className="flex-1">
        <div className="flex flex-col gap-3.5 md:grid md:grid-cols-2 md:items-start">
        <div className="tile-float">
          <Stagger className="grid grid-cols-2 [&>*:nth-child(n+3)]:border-t [&>*:nth-child(odd)]:border-r [&>*]:border-surface-border">
            <Stat label="Duration">{formatDuration(totalElapsedMs)}</Stat>
            <Stat label="Exercises"><CountUp value={stats.totalExercises} /></Stat>
            <Stat label="Sets done"><CountUp value={stats.completedSets} />/{stats.totalSets}</Stat>
            <Stat label="Total reps"><CountUp value={stats.totalReps} /></Stat>
          </Stagger>
          {stats.totalVolume > 0 && (
            <div className="flex items-center justify-between gap-3 border-t border-surface-border px-[18px] py-4">
              <span className="text-base text-slate-500">Total volume</span>
              <CountUp value={stats.totalVolume} suffix=" kg" className="text-[22px] font-semibold text-slate-900" />
            </div>
          )}
        </div>

        {/* Performance chart: time per exercise (horizontal bars) */}
        {stats.exerciseTimes.length > 0 && (
          <section className="tile p-[18px] md:row-span-2">
            <h3 className="text-[19px] font-bold leading-[26px] text-slate-900">Time per exercise</h3>
            <div className="mt-3.5 space-y-3.5">
              {stats.exerciseTimes.map((ex, i) => {
                const pct = Math.max(8, (ex.durationMs / maxDuration) * 100)
                return (
                  <div key={i}>
                    <div className="mb-1.5 flex items-center justify-between gap-3 text-[15px] leading-5">
                      <p className="min-w-0 truncate font-semibold text-slate-900">{ex.name}</p>
                      <p className="shrink-0 text-slate-500">{formatMins(ex.durationMs)}</p>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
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

            {/* Fastest / slowest callout */}
            {stats.exerciseTimes.length >= 2 && stats.fastest && stats.slowest && (
              <p className="mt-[18px] break-words text-[15px] leading-[21px] text-slate-500">
                Fastest was {stats.fastest.name}. {stats.slowest.name} took the most time.
              </p>
            )}
          </section>
        )}

        {/* Muscle groups hit */}
        {targetBreakdown.length > 0 && (
          <section className="tile p-[18px]">
            <h3 className="text-[19px] font-bold leading-[26px] text-slate-900">Muscles worked</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {targetBreakdown.map(({ name, sets }) => (
                <span key={name} className="inline-flex min-h-[30px] items-center rounded-full bg-slate-100 px-3 text-sm font-semibold text-slate-900">
                  {name}, {sets} {sets === 1 ? 'set' : 'sets'}
                </span>
              ))}
            </div>
          </section>
        )}

        </div>

        {/* Save status; never blocks the summary */}
        <p className="text-center text-[15px] leading-[21px] text-slate-500" role={saveState === 'error' ? 'alert' : 'status'}>
          {saveState === 'saving' && 'Saving...'}
          {saveState === 'saved' && (
            <>Saved to your history. <Link href="/m/progress/workouts" className="font-bold text-slate-900 underline">View</Link></>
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

        {/* Pinned to the bottom of the full-screen overlay (no bottom nav under it) */}
        <div className="sticky bottom-0 mt-auto bg-surface-secondary pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] pt-2">
          <button type="button" onClick={onDone} className="pill-btn">
            Done
          </button>
        </div>
      </MemberBody>
    </div>
  )
}
