'use client'

import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { Check, Dumbbell, Play, RotateCcw } from 'lucide-react'
import type { WorkoutProgram } from '@/types/member-db'
import type { Json } from '@/types/member-db'
import type { LastWeights } from '@/types/progress'
import { Stagger, StaggerItem } from '@/components/ui/motion'
import { cn, formatIST } from '@/lib/utils'
import { normaliseExerciseName } from '@/types/progress'
import FocusOverlay from './FocusOverlay'
import { isWorkoutSaved, saveWorkout, unsentKeptText, useUnsentWorkouts } from './outbox'
import WorkoutSession, { lastTimeText, newClientId } from './WorkoutSession'

interface ExerciseSet {
  exerciseName?: string
  reps?: string
  weight?: string
  rest?: string
}

interface ExerciseInstance {
  id: string
  name: string
  type: string
  target: string
  notes: string
  progressions: Record<number, ExerciseSet[]>
}

interface Props {
  program: WorkoutProgram
  lastWeights: LastWeights
  memberId: string
  /** Asks before a workout in progress is replaced; false = keep that one. */
  mayStart: () => boolean
  /** The live session was closed: a workout in progress may have been stored. */
  onLeave: () => void
  /** A session for this program is already logged today (India day). */
  doneToday: boolean
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

function parseSchedule(raw: Json): Record<string, ExerciseInstance[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, ExerciseInstance[]> = {}
  for (const day of DAYS) {
    const entries = (raw as Record<string, unknown>)[day]
    out[day] = Array.isArray(entries) ? entries as ExerciseInstance[] : []
  }
  return out
}

export default function WorkoutDetail({ program, lastWeights, memberId, mayStart, onLeave, doneToday }: Props) {
  // The Indian weekday, worked out per visit: a module constant went stale on a warm server.
  const [TODAY_KEY] = useState(() => formatIST(new Date(), 'EEE'))
  const [activeDay, setActiveDay] = useState<string>(TODAY_KEY)
  const [sessionStarted, setSessionStarted] = useState(false)
  // "Do it by myself": the member trained without the phone, so the day is saved as done in one tap.
  const [confirmSelf, setConfirmSelf] = useState(false)
  // Day -> client_id of the self-logged session sent from this screen.
  const [selfIds, setSelfIds] = useState<Record<string, string>>({})
  const unsent = useUnsentWorkouts()
  const [confirmRepeat, setConfirmRepeat] = useState(false)

  const startSession = () => { if (mayStart()) setSessionStarted(true) }

  const schedule = useMemo(() => parseSchedule(program.schedule), [program.schedule])
  const exercises = schedule[activeDay] ?? []

  // Get sets for week 1 as the default display
  const getExerciseSets = (ex: ExerciseInstance): ExerciseSet[] => {
    if (!ex.progressions) return []
    // Find the first available week
    const weeks = Object.keys(ex.progressions).map(Number).sort((a, b) => a - b)
    if (weeks.length === 0) return []
    return ex.progressions[weeks[0]] ?? []
  }

  // Days that have at least one exercise
  const activeDays = DAYS.filter(d => (schedule[d] ?? []).length > 0)

  // The one sent from here, or one for this day still waiting from an earlier visit.
  const selfId = selfIds[activeDay]
  const selfEntry = unsent.find(({ payload: p }) => selfId
    ? p.client_id === selfId
    : p.duration_seconds === 0 && p.program_name === program.name && p.day_label === activeDay)
  const selfLog = selfEntry
    ? (selfEntry.sending ? 'saving' : 'error')
    : selfId && isWorkoutSaved(selfId) ? 'saved' : 'idle'

  // Marked at once; the outbox holds it until the server confirms, and keeps it if that fails.
  function markDoneByMyself() {
    const clientId = newClientId()
    setConfirmSelf(false)
    setSelfIds(ids => ({ ...ids, [activeDay]: clientId }))
    void saveWorkout({
      client_id: clientId,
      program_name: program.name,
      day_label: activeDay,
      started_at: new Date().toISOString(),
      duration_seconds: 0,
      exercises: exercises.map(ex => ({
        // Same limits as a finished session: the server refuses a longer name, and Retry could never succeed.
        name: ex.name.trim().slice(0, 80) || 'Exercise',
        sets: (getExerciseSets(ex).length > 0 ? getExerciseSets(ex) : [{ reps: '10' }]).map(s => {
          const reps = parseInt(s.reps ?? '', 10)
          return { reps: Number.isFinite(reps) ? reps : null, weight_kg: null, done: true }
        }),
      })),
    })
  }

  const inSession = sessionStarted && exercises.length > 0
  const totalSets = exercises.reduce((n, ex) => n + Math.max(getExerciseSets(ex).length, 1), 0)

  return (
    <div>
      {/* Day strip: today preselected */}
      {activeDays.length > 0 && (
        <div className="rail mb-4" role="tablist" aria-label="Workout day">
          {activeDays.map(day => (
            <button
              key={day}
              type="button"
              role="tab"
              aria-selected={activeDay === day}
              onClick={() => setActiveDay(day)}
              className={cn(
                'flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-full text-xs font-bold transition-colors active:scale-95',
                activeDay === day ? 'bg-brand-500 text-white' : 'bg-surface-secondary text-slate-600',
                day === TODAY_KEY && activeDay !== day && 'ring-2 ring-brand-200',
              )}
            >
              {day}
              {day === TODAY_KEY && <span className="text-[9px] font-semibold opacity-80">Today</span>}
            </button>
          ))}
        </div>
      )}

      {/* Day summary, then the exercise list for the selected day */}
      {exercises.length === 0 ? (
        <div className="tile flex flex-col items-center py-10 text-center">
          <Dumbbell className="mb-2 h-8 w-8 text-slate-200" />
          <p className="text-sm font-bold text-slate-600">Rest Day</p>
          <p className="mt-1 text-xs text-slate-400">No exercises scheduled for {activeDay}.</p>
        </div>
      ) : (
        <>
          <p className="mb-3 text-sm font-semibold text-slate-500">
            {exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'} · {totalSets} sets
          </p>

          {/* Keyed by day so the tiles re-enter when the day chip changes */}
          <Stagger key={activeDay} className="mb-5 space-y-3">
            {exercises.map((ex, idx) => {
              const sets = getExerciseSets(ex)
              const reps = [...new Set(sets.map(s => s.reps).filter(Boolean))].join(' / ')
              const last = lastTimeText(lastWeights[normaliseExerciseName(ex.name)])
              return (
                <StaggerItem key={ex.id}>
                  <div className="tile flex items-center gap-3 p-4">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-xs font-bold text-brand-600">
                      {idx + 1}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">{ex.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {sets.length > 0 ? `${sets.length} x ${reps || '-'}` : ex.target}
                        {last && <span className="text-slate-400"> · Last {last}</span>}
                      </p>
                      {ex.notes && <p className="mt-1 text-[11px] italic text-slate-400">{ex.notes}</p>}
                    </div>
                  </div>
                </StaggerItem>
              )
            })}
          </Stagger>

          {/* Sticky so it stays reachable on long days; offset clears the floating bottom nav */}
          <div className="sticky bottom-[calc(var(--bottom-nav-height)+0.75rem+var(--pwa-safe-bottom)+0.75rem)] z-10">
            <button
              type="button"
              // Only today's plan counts as "already done"; other days are a deliberate choice.
              onClick={() => ((doneToday || selfIds[TODAY_KEY]) && activeDay === TODAY_KEY ? setConfirmRepeat(true) : startSession())}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-brand-500 text-sm font-bold text-white shadow-lg shadow-brand-500/30 transition-transform active:scale-[0.97] hover:bg-brand-600"
            >
              <Play className="h-5 w-5" fill="currentColor" />
              Start workout
            </button>
          </div>

          {selfLog === 'saved' ? (
            <p role="status" className="mt-3 text-center text-sm font-semibold text-emerald-600">
              Marked as completed. <Link href="/m/progress/workouts" className="underline">See your history</Link>
            </p>
          ) : selfEntry && selfLog === 'saving' ? (
            <p role="status" aria-busy="true" className="mt-3 text-center text-sm font-semibold text-slate-500">
              Marked as completed. Saving…
            </p>
          ) : selfEntry ? (
            <p role="alert" className="mt-3 text-center text-sm font-semibold text-red-600">
              Not saved yet. {unsentKeptText()}{' '}
              <button type="button" onClick={() => void saveWorkout(selfEntry.payload)} className="min-h-11 px-3 font-bold underline">
                Retry
              </button>
            </p>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmSelf(true)}
              className="mt-2 min-h-[44px] w-full text-center text-sm font-semibold text-slate-500"
            >
              Do it by myself
            </button>
          )}

          {/* Portalled so the blur covers the top bar and bottom nav too. */}
          {confirmSelf && createPortal(
            <div
              className="modal-overlay fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-ink-950/60 p-5 backdrop-blur-md"
              onClick={() => setConfirmSelf(false)}
              onKeyDown={(e) => { if (e.key === 'Escape') setConfirmSelf(false) }}
            >
              <div
                role="dialog" aria-modal="true" aria-labelledby="self-log-title"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-3xl border border-surface-border bg-surface p-6 text-center shadow-2xl"
              >
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                  <Check aria-hidden="true" className="h-7 w-7" />
                </span>
                <p id="self-log-title" className="mt-4 text-lg font-bold text-slate-900">Mark today's workout as completed?</p>
                <p className="mt-2 text-sm text-slate-500">
                  All sets are saved as done, without weights. Use this when you trained without the app.
                </p>
                <div className="mt-5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setConfirmSelf(false)}
                    className="min-h-[44px] rounded-full bg-slate-100 text-sm font-bold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={markDoneByMyself}
                    className="min-h-[44px] rounded-full bg-emerald-600 text-sm font-bold text-white"
                  >
                    Mark done
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}
        </>
      )}

      {confirmRepeat && createPortal(
        <div
          className="modal-overlay fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-ink-950/60 p-5 backdrop-blur-md"
          onClick={() => setConfirmRepeat(false)}
          onKeyDown={(e) => { if (e.key === 'Escape') setConfirmRepeat(false) }}
        >
          <div
            role="dialog" aria-modal="true" aria-labelledby="repeat-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-surface-border bg-surface p-6 text-center shadow-2xl"
          >
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
              <RotateCcw aria-hidden="true" className="h-7 w-7" />
            </span>
            <p id="repeat-title" className="mt-4 text-lg font-bold text-slate-900">Already completed today</p>
            <p className="mt-2 text-sm text-slate-500">You finished today&apos;s workout. Want to do it again?</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmRepeat(false)}
                className="min-h-[44px] rounded-full bg-slate-100 text-sm font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => { setConfirmRepeat(false); startSession() }}
                className="min-h-[44px] rounded-full bg-brand-500 text-sm font-bold text-white"
              >
                Continue
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Live session: full-screen focus mode over the whole shell */}
      {inSession && (
        <FocusOverlay>
          <WorkoutSession
            programName={program.name}
            lastWeights={lastWeights}
            memberId={memberId}
            dayLabel={activeDay}
            exercises={exercises.map(ex => ({
              id: ex.id,
              name: ex.name,
              target: ex.target,
              type: ex.type,
              notes: ex.notes,
              sets: getExerciseSets(ex),
            }))}
            onFinish={() => { setSessionStarted(false); onLeave() }}
            onBack={() => { setSessionStarted(false); onLeave() }}
          />
        </FocusOverlay>
      )}
    </div>
  )
}
