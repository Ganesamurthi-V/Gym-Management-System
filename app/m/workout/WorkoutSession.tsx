'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Check, ChevronRight, Minus, Plus, X } from 'lucide-react'
import { Sheet } from '@/components/ui/motion'
import { DialCaption, DialNumber, DialRing } from '@/components/member/DialRing'
import { spring, stepMotion } from '@/lib/motion'
import { PROGRESS_LIMITS, normaliseExerciseName, type LastWeights } from '@/types/progress'
import WorkoutComplete, { type SaveState } from './WorkoutComplete'
import { saveWorkout } from './outbox'
import { clearDraft, nextOpenExercise, resumedLog, switchExercise, undoLastSet, writeDraft, type SessionDraft } from './sessionDraft'
import { cn } from '@/lib/utils'

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ExerciseSet {
  exerciseName?: string
  reps?: string
  weight?: string
  rest?: string
}

export interface SessionExercise {
  id: string
  name: string
  target: string
  type: string
  notes: string
  sets: ExerciseSet[]
}

interface Props {
  programName: string
  dayLabel: string
  exercises: SessionExercise[]
  lastWeights: LastWeights
  memberId: string
  /** Carry on with this one instead of starting from the first set. */
  resume?: SessionDraft
  onFinish: () => void
  onBack: () => void
}

interface SetLog {
  planned: ExerciseSet
  completed: boolean
  completedAt: number | null // timestamp
  actualWeight: string // text typed by the member; '' = none
  actualReps?: number // unset until done or changed: the planned number
}

interface ExerciseLog {
  exercise: SessionExercise
  sets: SetLog[]
  startedAt: number | null
  finishedAt: number | null
  leftAt?: number | null
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function parseRestSeconds(rest: string | undefined): number {
  if (!rest) return 0
  const num = parseInt(rest, 10)
  return Number.isFinite(num) && num > 0 ? num : 0
}

/** Empty -> null (bodyweight); invalid or out of range -> undefined. Accepts "42,5". */
function parseWeight(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 && n <= PROGRESS_LIMITS.liftMax ? n : undefined
}

function plannedNumber(text: string | undefined): number | null {
  const n = parseFloat(text ?? '')
  return Number.isFinite(n) ? n : null
}

const repsOf = (set: SetLog): number | null => set.actualReps ?? plannedNumber(set.planned.reps)

const stepButton = 'flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-hero-track text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40'
const mainButton = 'flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-white text-lg font-bold text-ink-950 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-50 [@media(max-height:700px)]:min-h-[52px]'
const quietButton = 'flex min-h-[44px] w-full min-w-0 items-center justify-center gap-1 rounded-[14px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white'

/** One minus / value / plus line: weight and reps. */
function Stepper({ label, onLess, onMore, lessDisabled, hint, children }: Readonly<{
  label: string
  onLess: () => void
  onMore: () => void
  lessDisabled: boolean
  hint: string
  children: React.ReactNode
}>) {
  return (
    <div className="flex items-center justify-between gap-3 px-1.5">
      <button type="button" onClick={onLess} disabled={lessDisabled} aria-label={`Less ${label}`} className={stepButton}>
        <Minus aria-hidden="true" className="h-5 w-5" strokeWidth={2.5} />
      </button>
      <div className="min-w-0 text-center">
        {children}
        <p className="break-words text-sm leading-[18px] text-hero-muted">{hint}</p>
      </div>
      <button type="button" onClick={onMore} aria-label={`More ${label}`} className={stepButton}>
        <Plus aria-hidden="true" className="h-5 w-5" strokeWidth={2.5} />
      </button>
    </div>
  )
}

export function newClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.floor(Math.random() * 16)
    return (c === 'x' ? r : (r & 3) | 8).toString(16)
  })
}

/** Short "Last time" hint: one value if all sets match, otherwise "40 / 42.5 / 45". */
export function lastTimeText(weights: (number | null)[] | undefined): string | null {
  const w = (weights ?? []).filter((x): x is number => x != null)
  if (w.length === 0) return null
  const unique = [...new Set(w)]
  return `${unique.length === 1 ? unique[0] : unique.join(' / ')} kg`
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function WorkoutSession({ programName, dayLabel, exercises, lastWeights, memberId, resume, onFinish, onBack }: Props) {
  const reduce = useReducedMotion()
  // Build the full log structure on mount
  const initialLog = useMemo<ExerciseLog[]>(() =>
    exercises.map(ex => ({
      exercise: ex,
      sets: (ex.sets.length > 0 ? ex.sets : [{ reps: '10', weight: '', rest: '60' }]).map((s, i) => {
        const prefill = lastWeights[normaliseExerciseName(ex.name)]?.[i] ?? plannedNumber(s.weight)
        return {
          planned: s,
          completed: false,
          completedAt: null,
          actualWeight: prefill != null ? String(prefill) : '',
        }
      }),
      startedAt: null,
      finishedAt: null,
    })),
  [exercises, lastWeights])

  const [log, setLog] = useState<ExerciseLog[]>(() => (resume ? resumedLog(resume, Date.now()) : initialLog))
  const [currentExIdx, setCurrentExIdx] = useState(resume?.exIdx ?? 0)
  const [currentSetIdx, setCurrentSetIdx] = useState(resume?.setIdx ?? 0)
  // Shifted when carrying on, so the time away is not counted as training.
  const [sessionStartedAt] = useState(() => Date.now() - (resume?.elapsedMs ?? 0))
  const [elapsed, setElapsed] = useState(resume?.elapsedMs ?? 0)
  const [isComplete, setIsComplete] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('saving')
  const clientIdRef = useRef(resume?.clientId ?? newClientId())
  const startedAtRef = useRef(resume?.startedAt ?? new Date(sessionStartedAt).toISOString())
  const saveStartedRef = useRef(false)
  // "Complete set" is replaced under the finger by Skip Rest, the next set or Done: the second half of
  // a double tap must not press that one too.
  const completedAtRef = useRef(0)
  const isSecondTap = () => Date.now() - completedAtRef.current < 500

  // Rest timer state
  const [restCountdown, setRestCountdown] = useState(0)
  const [restTotal, setRestTotal] = useState(1)
  const [isResting, setIsResting] = useState(false)
  const [queueOpen, setQueueOpen] = useState(false)
  const [exitOpen, setExitOpen] = useState(false)
  // As they were when the workout began: a refresh after saving must not compare the workout with itself.
  const [previousWeights] = useState(lastWeights)
  const restTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Session timer
  useEffect(() => {
    if (isComplete) return
    const t = setInterval(() => setElapsed(Date.now() - sessionStartedAt), 1000)
    return () => clearInterval(t)
  }, [sessionStartedAt, isComplete])

  // Rest countdown
  useEffect(() => {
    if (!isResting || restCountdown <= 0) {
      if (restTimerRef.current) clearInterval(restTimerRef.current)
      if (isResting && restCountdown <= 0) setIsResting(false)
      return
    }
    restTimerRef.current = setInterval(() => {
      setRestCountdown(prev => {
        if (prev <= 1) {
          setIsResting(false)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => { if (restTimerRef.current) clearInterval(restTimerRef.current) }
  }, [isResting, restCountdown])

  // Mark the current exercise as started on first interaction
  useEffect(() => {
    setLog(prev => {
      const next = [...prev]
      if (next[currentExIdx] && !next[currentExIdx].startedAt) {
        next[currentExIdx] = { ...next[currentExIdx], startedAt: Date.now() }
      }
      return next
    })
  }, [currentExIdx])

  // Kept from the first set done or weight typed. Opening a workout and leaving stores nothing.
  const touchedRef = useRef(!!resume)
  useEffect(() => {
    if (!touchedRef.current || isComplete) return
    const now = Date.now()
    writeDraft(memberId, {
      clientId: clientIdRef.current,
      programName,
      dayLabel,
      startedAt: startedAtRef.current,
      savedAt: now,
      elapsedMs: now - sessionStartedAt,
      exIdx: currentExIdx,
      setIdx: currentSetIdx,
      log,
    })
  }, [log, currentExIdx, currentSetIdx, isComplete, memberId, programName, dayLabel, sessionStartedAt])

  const currentExercise = log[currentExIdx]
  const currentSet = currentExercise?.sets[currentSetIdx]
  const weightInvalid = currentSet ? parseWeight(currentSet.actualWeight) === undefined : false
  const lastHint = currentExercise ? lastTimeText(lastWeights[normaliseExerciseName(currentExercise.exercise.name)]) : null
  const totalSets = log.reduce((sum, ex) => sum + ex.sets.length, 0)
  const completedSets = log.reduce((sum, ex) => sum + ex.sets.filter(s => s.completed).length, 0)
  const progress = totalSets > 0 ? completedSets / totalSets : 0

  const stopRest = () => {
    setRestCountdown(0)
    setIsResting(false)
  }

  const completeSet = useCallback(() => {
    const now = Date.now()
    if (now - completedAtRef.current < 500) return
    completedAtRef.current = now
    touchedRef.current = true

    const sets = currentExercise.sets.map((s, i) =>
      i === currentSetIdx ? { ...s, completed: true, completedAt: now, actualReps: repsOf(s) ?? undefined } : s)
    const exerciseDone = sets.every(s => s.completed)
    const next = log.map((ex, i) => i === currentExIdx ? { ...ex, sets, finishedAt: exerciseDone ? now : null } : ex)

    // Sets of this exercise first, then whichever exercise still has one.
    const target = exerciseDone ? nextOpenExercise(next, currentExIdx) : currentExIdx
    if (target < 0) {
      // All done!
      setLog(next)
      setIsComplete(true)
      return
    }
    setLog(switchExercise(next, currentExIdx, target, now))
    setCurrentExIdx(target)
    setCurrentSetIdx(next[target].sets.findIndex(s => !s.completed))

    // Start rest timer if the set has a rest value
    const restSec = parseRestSeconds(currentSet?.planned.rest)
    if (restSec > 0) {
      setRestTotal(restSec)
      setRestCountdown(restSec)
      setIsResting(true)
    }
  }, [currentExIdx, currentSetIdx, currentExercise, currentSet, log])

  const changeSet = (change: Partial<SetLog>) => {
    touchedRef.current = true
    setLog(prev => prev.map((ex, ei) => ei !== currentExIdx ? ex : {
      ...ex,
      sets: ex.sets.map((s, si) => si === currentSetIdx ? { ...s, ...change } : s),
    }))
  }

  const jumpTo = (i: number) => {
    setQueueOpen(false)
    if (i === currentExIdx) return
    stopRest()
    setLog(switchExercise(log, currentExIdx, i, Date.now()))
    setCurrentExIdx(i)
    setCurrentSetIdx(log[i].sets.findIndex(s => !s.completed))
  }

  const undo = () => {
    const now = Date.now()
    if (now - completedAtRef.current < 500) return
    completedAtRef.current = now
    const back = undoLastSet(log, currentExIdx, now)
    if (!back) return
    stopRest()
    setLog(back.log)
    setCurrentExIdx(back.exIdx)
    setCurrentSetIdx(back.setIdx)
  }

  /** Save what is done so far; the sets not done are saved as not done. */
  const finishEarly = () => {
    const now = Date.now()
    completedAtRef.current = now
    setExitOpen(false)
    stopRest()
    setLog(log.map(ex => !ex.finishedAt && ex.sets.some(s => s.completed) ? { ...ex, finishedAt: ex.leftAt ?? now } : ex))
    setIsComplete(true)
  }

  const saveSession = useCallback(async () => {
    setSaveState('saving')
    // Kept in the outbox until the server confirms, even if this screen is closed first.
    const saved = await saveWorkout({
      client_id: clientIdRef.current,
      program_name: programName,
      day_label: dayLabel,
      started_at: startedAtRef.current,
      // The server takes at most a day: a session left open overnight must still save.
      duration_seconds: Math.min(Math.round(elapsed / 1000), 86400),
      exercises: log.map(ex => ({
        // The server refuses names over 80 characters, and a refused workout could never be saved.
        name: ex.exercise.name.trim().slice(0, 80) || 'Exercise',
        sets: ex.sets.map(s => {
          const reps = repsOf(s)
          return {
            reps: reps == null ? null : Math.trunc(reps),
            weight_kg: parseWeight(s.actualWeight) ?? null,
            done: s.completed,
          }
        }),
      })),
    })
    setSaveState(saved ? 'saved' : 'error')
  }, [programName, dayLabel, elapsed, log])

  // Save once when the session completes; Retry re-sends the same client_id.
  useEffect(() => {
    if (!isComplete || saveStartedRef.current) return
    saveStartedRef.current = true
    void saveSession()
    // saveSession has put it in the outbox by now, before its request.
    clearDraft(memberId)
  }, [isComplete, saveSession, memberId])

  const skipRest = useCallback(() => {
    if (Date.now() - completedAtRef.current < 500) return
    setRestCountdown(0)
    setIsResting(false)
  }, [])

  // ── Completed view ──────────────────────────────────────────────────────────
  if (isComplete) {
    return (
      <motion.div
        initial={{ opacity: 0, y: reduce ? 0 : 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={spring}
        className="flex flex-1 flex-col"
      >
        <WorkoutComplete
          programName={programName}
          dayLabel={dayLabel}
          log={log}
          lastWeights={previousWeights}
          totalElapsedMs={elapsed}
          saveState={saveState}
          onRetrySave={() => void saveSession()}
          onDone={() => { if (!isSecondTap()) onFinish() }}
        />
      </motion.div>
    )
  }

  // ── Active session view (rendered inside the full-screen FocusOverlay) ──────
  const doneInExercise = currentExercise ? currentExercise.sets.filter(s => s.completed).length : 0
  const setsInExercise = currentExercise?.sets.length ?? 0
  const nextIdx = nextOpenExercise(log, currentExIdx)

  const weight = currentSet ? parseWeight(currentSet.actualWeight) : null
  // The step follows the weight this set started from, so minus and plus undo each other.
  const startWeight = (currentExercise && lastWeights[normaliseExerciseName(currentExercise.exercise.name)]?.[currentSetIdx])
    ?? plannedNumber(currentSet?.planned.weight) ?? weight ?? 0
  const step = startWeight < 30 ? 1 : 2.5
  const nudgeWeight = (by: number) => {
    const next = Math.min(PROGRESS_LIMITS.liftMax, Math.max(0, Math.round(((weight ?? 0) + by) * 100) / 100))
    changeSet({ actualWeight: next > 0 ? String(next) : '' })
  }
  const reps = currentSet ? repsOf(currentSet) : null
  const plannedReps = currentSet?.planned.reps?.trim()
  const plannedWeight = currentSet?.planned.weight?.trim()

  return (
    <div className="flex flex-1 flex-col">

      {/* Top row */}
      <div className="flex h-[68px] items-center gap-2 px-5 [@media(max-height:700px)]:h-14">
        <button
          type="button"
          onClick={() => completedSets > 0 ? setExitOpen(true) : onBack()}
          aria-label="Exit workout"
          className="-ml-2 flex h-11 w-[4.5rem] shrink-0 items-center gap-1.5 rounded-[14px] px-1.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
        >
          <X aria-hidden="true" className="h-[22px] w-[22px]" strokeWidth={1.75} />
          Exit
        </button>
        <p className="min-w-0 flex-1 truncate text-center text-[17px] font-semibold">{programName}</p>
        <p className="w-16 shrink-0 text-right text-[17px] font-semibold tabular-nums">{formatTime(elapsed)}</p>
      </div>

      {/* Overall progress: scaleX (transform) instead of animating width: no layout work per frame */}
      <div
        role="progressbar"
        aria-label={`${completedSets} of ${totalSets} sets done`}
        aria-valuemin={0}
        aria-valuemax={totalSets}
        aria-valuenow={completedSets}
        className="mx-5 h-1.5 overflow-hidden rounded-full bg-hero-track"
      >
        <motion.div
          className="h-full origin-left rounded-full bg-hero-silver"
          initial={false}
          animate={{ scaleX: progress }}
          transition={spring}
        />
      </div>

      {/* From md (tablet, or a phone held sideways): ring on the left, exercise and controls on the right */}
      <div className="flex flex-1 flex-col md:grid md:grid-cols-2 md:content-center">
      {/* Centre: ring (sets done, or the rest countdown), then the exercise */}
      {currentExercise && (
        <div className="flex flex-1 flex-col items-center px-5 pb-2 pt-[26px] text-center [@media(max-height:700px)]:pt-3 [@media(max-height:600px)]:pt-2 md:contents">
          <DialRing
            key={isResting ? 'rest' : 'sets'}
            size={224}
            className="[@media(min-height:601px)_and_(max-height:700px)_and_(max-width:767px)]:!w-[156px] [@media(max-height:600px)_and_(max-width:767px)]:!w-[120px] md:col-start-1 md:row-span-2 md:row-start-1 md:self-center md:justify-self-center md:!w-[clamp(156px,55dvh,224px)]"
            value={isResting ? restCountdown / restTotal : setsInExercise ? doneInExercise / setsInExercise : 0}
            label={isResting ? `Rest, ${restCountdown} seconds left` : `${doneInExercise} of ${setsInExercise} sets done`}
          >
            <DialNumber className="text-[min(72px,31cqw)] font-bold">{isResting ? restCountdown : `${doneInExercise}/${setsInExercise}`}</DialNumber>
            <DialCaption className="font-semibold">{isResting ? 'seconds' : 'sets done'}</DialCaption>
          </DialRing>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${currentExIdx}-${isResting}`}
              {...stepMotion(reduce)}
              className="mt-[22px] w-full break-words [@media(max-height:700px)]:mt-2 md:col-start-2 md:row-start-1 md:mt-0 md:self-end md:px-5 md:text-center"
            >
              {isResting ? (
                <>
                  <h2 className="text-[34px] font-bold leading-10 tracking-[-0.015em]">Rest</h2>
                  <p className="mt-1 text-lg leading-6">
                    Next: set {currentSetIdx + 1} of {currentExercise.exercise.name}
                  </p>
                </>
              ) : (
                <>
                  <p className="leading-[22px] text-hero-muted">Exercise {currentExIdx + 1} of {log.length}</p>
                  <h2 className="text-[30px] font-bold leading-9 tracking-[-0.015em] [@media(max-height:700px)]:text-[24px] [@media(max-height:700px)]:leading-7">{currentExercise.exercise.name}</h2>
                  <p className="mt-1.5 text-xl font-bold leading-[26px] [@media(max-height:700px)]:mt-0.5">Set {currentSetIdx + 1} of {setsInExercise}</p>
                  {currentExercise.exercise.notes && (
                    <p className="mt-1.5 text-sm leading-[18px] text-hero-muted">{currentExercise.exercise.notes}</p>
                  )}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}

      {/* Weight, reps and primary action, pinned to the bottom of the overlay */}
      <div className="sticky bottom-0 flex flex-col bg-hero px-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] pt-2 [@media(max-height:700px)]:pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] [@media(max-height:500px)]:static md:static md:col-start-2 md:row-start-2 md:self-start">
        {!isResting && currentSet && (
          <div className="flex flex-col gap-1.5 [@media(max-height:700px)]:gap-1">
            {/* Weight actually used for the current set */}
            <Stepper
              label="weight"
              onLess={() => nudgeWeight(-step)}
              onMore={() => nudgeWeight(step)}
              lessDisabled={!weight}
              hint={weightInvalid ? `Use 0 to ${PROGRESS_LIMITS.liftMax} kg`
                : lastHint ? `Last time ${lastHint}`
                : plannedWeight ? `Planned ${plannedWeight}` : 'Weight used'}
            >
              <label className="flex items-baseline justify-center gap-1.5">
                <span className="sr-only">Weight used, set {currentSetIdx + 1}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={currentSet.actualWeight}
                  onChange={e => changeSet({ actualWeight: e.target.value })}
                  placeholder="0"
                  aria-invalid={weightInvalid}
                  style={{ width: `${Math.max(2, currentSet.actualWeight.length) + 0.5}ch` }}
                  className="h-11 max-w-[8rem] rounded-xl bg-transparent text-center text-[32px] font-bold tabular-nums text-white placeholder:text-hero-muted focus:outline-none focus:ring-2 focus:ring-white aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-red-500"
                />
                <span className="text-[15px] font-bold">kg</span>
              </label>
            </Stepper>
            <Stepper
              label="reps"
              onLess={() => changeSet({ actualReps: Math.max(1, (reps ?? 1) - 1) })}
              onMore={() => changeSet({ actualReps: Math.min(1000, (reps ?? 0) + 1) })}
              lessDisabled={reps == null || reps <= 1}
              hint={!plannedReps ? 'Reps done' : /^\d+$/.test(plannedReps) ? `Goal ${plannedReps} reps` : `Goal ${plannedReps}`}
            >
              <p aria-live="polite" className="flex h-11 items-baseline justify-center gap-1.5 leading-[44px]">
                <span className="text-[32px] font-bold tabular-nums">{reps ?? '-'}</span>
                <span className="text-[15px] font-bold">reps</span>
              </p>
            </Stepper>
          </div>
        )}

        {isResting ? (
          <button type="button" onClick={skipRest} className={mainButton}>
            Skip rest
          </button>
        ) : currentExercise && currentSet ? (
          <button type="button" onClick={completeSet} disabled={weightInvalid} className={cn(mainButton, 'mt-3.5 [@media(max-height:700px)]:mt-2')}>
            <Check aria-hidden="true" className="h-5 w-5" strokeWidth={3} />
            Complete set {currentSetIdx + 1}
          </button>
        ) : null}

        {completedSets > 0 && (
          <button type="button" onClick={undo} className={cn(quietButton, 'mt-1.5 text-[15px] font-semibold [@media(max-height:700px)]:mt-0')}>
            Undo last set
          </button>
        )}

        <button type="button" onClick={() => setQueueOpen(true)} aria-haspopup="dialog" className={cn(quietButton, 'text-sm font-medium text-[#D6D9DD]')}>
          <span className="truncate">{nextIdx >= 0 ? `Up next: ${log[nextIdx].exercise.name}` : 'Last exercise'}</span>
          <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        </button>
      </div>
      </div>

      {/* Exercise list: tap one to go to it */}
      <Sheet open={queueOpen} onOpenChange={setQueueOpen} title="All exercises" description="Tap one to go to it.">
        <div className="divide-y divide-surface-border border-b border-surface-border">
          {log.map((exLog, i) => {
            const done = exLog.sets.filter(s => s.completed).length
            const all = done === exLog.sets.length
            return (
              <button
                key={exLog.exercise.id}
                type="button"
                onClick={() => jumpTo(i)}
                disabled={all}
                aria-current={i === currentExIdx ? 'step' : undefined}
                className="flex min-h-[54px] w-full items-center justify-between gap-3 py-2 text-left"
              >
                <span className={cn('min-w-0 break-words text-[17px] font-bold', all ? 'text-slate-500' : 'text-slate-900')}>{exLog.exercise.name}</span>
                <span className="shrink-0 text-[15px] text-slate-500">
                  {all ? 'Done' : `${i === currentExIdx ? 'Now, ' : ''}${done} of ${exLog.sets.length} sets`}
                </span>
              </button>
            )
          })}
        </div>
        <button type="button" onClick={() => setQueueOpen(false)} className="pill-btn mt-4">Close</button>
      </Sheet>

      <Sheet open={exitOpen} onOpenChange={setExitOpen} title="Stop this workout?" description={`You have done ${completedSets} of ${totalSets} sets.`}>
        <div className="pt-2">
          <button type="button" onClick={() => setExitOpen(false)} className="pill-btn">Keep going</button>
          <button type="button" onClick={finishEarly} className="pill-btn-outline mt-2.5">Save and finish</button>
          {/* The draft stays on the phone, so this is not throwing anything away. */}
          <button type="button" onClick={onBack} className="mt-1 flex min-h-[48px] w-full items-center justify-center rounded-[14px] font-bold text-red-600">
            Leave, finish later
          </button>
        </div>
      </Sheet>
    </div>
  )
}
