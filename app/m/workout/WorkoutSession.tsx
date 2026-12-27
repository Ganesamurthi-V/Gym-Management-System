'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Check, ChevronRight, X } from 'lucide-react'
import { Sheet } from '@/components/ui/motion'
import { DialCaption, DialNumber, DialRing } from '@/components/member/DialRing'
import { spring } from '@/lib/motion'
import { PROGRESS_LIMITS, normaliseExerciseName, type LastWeights } from '@/types/progress'
import WorkoutComplete, { type SaveState } from './WorkoutComplete'
import { saveWorkout } from './outbox'
import { clearDraft, resumedLog, writeDraft, type SessionDraft } from './sessionDraft'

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
}

interface ExerciseLog {
  exercise: SessionExercise
  sets: SetLog[]
  startedAt: number | null
  finishedAt: number | null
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
  const [isResting, setIsResting] = useState(false)
  const [queueOpen, setQueueOpen] = useState(false)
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

  const completeSet = useCallback(() => {
    const now = Date.now()
    if (now - completedAtRef.current < 500) return
    completedAtRef.current = now
    touchedRef.current = true

    setLog(prev => {
      const next = [...prev]
      const exLog = { ...next[currentExIdx] }
      const sets = [...exLog.sets]
      sets[currentSetIdx] = { ...sets[currentSetIdx], completed: true, completedAt: now }
      exLog.sets = sets
      next[currentExIdx] = exLog
      return next
    })

    const isLastSetOfExercise = currentSetIdx >= currentExercise.sets.length - 1
    const isLastExercise = currentExIdx >= log.length - 1

    if (isLastSetOfExercise && isLastExercise) {
      // All done!
      setLog(prev => {
        const next = [...prev]
        next[currentExIdx] = { ...next[currentExIdx], finishedAt: now }
        return next
      })
      setIsComplete(true)
      return
    }

    // Start rest timer if the set has a rest value
    const restSec = parseRestSeconds(currentSet?.planned.rest)

    if (isLastSetOfExercise) {
      // Move to next exercise
      setLog(prev => {
        const next = [...prev]
        next[currentExIdx] = { ...next[currentExIdx], finishedAt: now }
        return next
      })
      setCurrentExIdx(prev => prev + 1)
      setCurrentSetIdx(0)

      if (restSec > 0) {
        setRestCountdown(restSec)
        setIsResting(true)
      }
    } else {
      // Move to next set
      setCurrentSetIdx(prev => prev + 1)

      if (restSec > 0) {
        setRestCountdown(restSec)
        setIsResting(true)
      }
    }
  }, [currentExIdx, currentSetIdx, currentExercise, currentSet, log.length])

  const setWeight = (text: string) => {
    touchedRef.current = true
    setLog(prev => prev.map((ex, ei) => ei !== currentExIdx ? ex : {
      ...ex,
      sets: ex.sets.map((s, si) => si === currentSetIdx ? { ...s, actualWeight: text } : s),
    }))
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
          const reps = parseInt(s.planned.reps ?? '', 10)
          return {
            reps: Number.isFinite(reps) ? reps : null,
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
          totalElapsedMs={elapsed}
          saveState={saveState}
          onRetrySave={() => void saveSession()}
          onDone={() => { if (!isSecondTap()) onFinish() }}
        />
      </motion.div>
    )
  }

  // ── Active session view (rendered inside the full-screen FocusOverlay) ──────
  // The rest that just ended was planned on the previous set (or the last set of the previous exercise).
  const prevSet = currentSetIdx > 0
    ? currentExercise?.sets[currentSetIdx - 1]
    : log[currentExIdx - 1]?.sets[log[currentExIdx - 1].sets.length - 1]
  const restTotal = Math.max(parseRestSeconds(prevSet?.planned.rest), restCountdown, 1)
  const doneInExercise = currentExercise ? currentExercise.sets.filter(s => s.completed).length : 0
  const setsInExercise = currentExercise?.sets.length ?? 0
  const upNext = log.slice(currentExIdx + 1)

  return (
    <div className="flex flex-1 flex-col">

      {/* Top row */}
      <div className="flex h-[68px] items-center gap-2 pl-2.5 pr-5 [@media(max-height:500px)]:h-14">
        <button
          type="button"
          onClick={onBack}
          aria-label="Exit workout"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
        >
          <X aria-hidden="true" className="h-6 w-6" strokeWidth={1.75} />
        </button>
        <p className="min-w-0 flex-1 truncate text-center text-[17px] font-semibold">{programName} · {dayLabel}</p>
        <p className="min-w-[2.75rem] shrink-0 text-right text-base font-semibold tabular-nums text-hero-muted">{formatTime(elapsed)}</p>
      </div>

      {/* Overall progress: scaleX (transform) instead of animating width: no layout work per frame */}
      <div
        role="progressbar"
        aria-label={`${completedSets} of ${totalSets} sets done`}
        aria-valuemin={0}
        aria-valuemax={totalSets}
        aria-valuenow={completedSets}
        className="mx-5 h-[5px] overflow-hidden rounded-full bg-hero-track"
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
        <div className="flex flex-1 flex-col items-center px-5 pb-4 pt-[30px] text-center [@media(max-height:700px)]:pb-2 [@media(max-height:700px)]:pt-3 [@media(max-height:600px)]:pt-2 md:contents">
          {isResting ? (
            <DialRing className="[@media(min-height:601px)_and_(max-height:700px)_and_(max-width:767px)]:!w-[156px] [@media(max-height:600px)_and_(max-width:767px)]:!w-[120px] md:col-start-1 md:row-span-2 md:row-start-1 md:self-center md:justify-self-center md:!w-[clamp(156px,55dvh,232px)]" value={restCountdown / restTotal} label={`Rest, ${restCountdown} seconds left`}>
              <DialNumber>{restCountdown}</DialNumber>
              <DialCaption>seconds</DialCaption>
            </DialRing>
          ) : (
            <DialRing
              className="[@media(min-height:601px)_and_(max-height:700px)_and_(max-width:767px)]:!w-[156px] [@media(max-height:600px)_and_(max-width:767px)]:!w-[120px] md:col-start-1 md:row-span-2 md:row-start-1 md:self-center md:justify-self-center md:!w-[clamp(156px,55dvh,232px)]"
              value={0}
              segments={{ done: doneInExercise, total: setsInExercise }}
              label={`${doneInExercise} of ${setsInExercise} sets done`}
            >
              <DialNumber className="text-[min(72px,31cqw)] leading-[0.88]">{doneInExercise}/{setsInExercise}</DialNumber>
              <DialCaption>sets</DialCaption>
            </DialRing>
          )}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentExIdx}
              initial={{ opacity: 0, x: reduce ? 0 : 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: reduce ? 0 : -24 }}
              transition={spring}
              className="mt-[26px] w-full break-words [@media(max-height:700px)]:mt-3 [@media(max-height:600px)]:mt-2 md:col-start-2 md:row-start-1 md:mt-0 md:self-end md:px-5 md:text-center"
            >
              {isResting ? (
                <>
                  <h2 className="text-[34px] font-semibold leading-10 tracking-[-0.015em]">Rest</h2>
                  <p className="mt-2 text-[17px] leading-6 text-hero-muted">
                    Next is set {currentSetIdx + 1} of {currentExercise.exercise.name}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[15px] font-semibold leading-5 text-hero-muted">Exercise {currentExIdx + 1} of {log.length}</p>
                  <h2 className="mt-1 text-[30px] font-semibold leading-9 tracking-[-0.015em]">{currentExercise.exercise.name}</h2>
                </>
              )}
              <p className="mt-1.5 text-[17px] leading-6 text-hero-silver">
                {currentSet ? `Set ${currentSetIdx + 1}` : ''}
                {currentSet?.planned.reps ? `, ${currentSet.planned.reps} reps` : ''}
                {currentSet?.planned.weight ? `, ${currentSet.planned.weight}` : ''}
              </p>
              <p className="mt-0.5 text-[15px] leading-[21px] text-hero-muted">{currentExercise.exercise.target} · {currentExercise.exercise.type}</p>
              {lastHint && <p className="mt-0.5 text-[15px] leading-[21px] text-hero-muted">Last time {lastHint}</p>}
              {currentExercise.exercise.notes && (
                <p className="mt-2 text-[13px] italic leading-[18px] text-hero-muted">{currentExercise.exercise.notes}</p>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}

      {/* Weight and primary action, pinned to the bottom of the overlay */}
      <div className="sticky bottom-0 flex flex-col gap-3.5 bg-hero px-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] pt-3 [@media(max-height:700px)]:gap-2 [@media(max-height:700px)]:pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] [@media(max-height:700px)]:pt-2 md:static md:col-start-2 md:row-start-2 md:self-start">
        {/* Weight actually used for the current set */}
        {!isResting && currentSet && !currentSet.completed && (
          <label className="flex min-h-[68px] items-center justify-between gap-3 rounded-3xl border border-hero-track bg-hero-raised pl-5 pr-2.5 [@media(max-height:700px)]:min-h-[58px] [@media(max-height:500px)]:min-h-[52px]">
            <span className="text-base font-semibold">
              Weight used<span className="sr-only">, set {currentSetIdx + 1}</span>
            </span>
            <span className="flex items-center gap-2.5">
              <input
                type="text"
                inputMode="decimal"
                value={currentSet.actualWeight}
                onChange={e => setWeight(e.target.value)}
                placeholder="0"
                aria-invalid={weightInvalid}
                className="h-12 w-[92px] rounded-2xl bg-hero text-center text-[22px] font-semibold text-white placeholder:text-hero-muted focus:outline-none focus:ring-2 focus:ring-white aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-red-500"
              />
              <span className="pr-2 text-base text-hero-muted">kg</span>
            </span>
          </label>
        )}

        {isResting ? (
          <button
            type="button"
            onClick={skipRest}
            className="flex min-h-[60px] w-full items-center justify-center [@media(max-height:500px)]:min-h-[52px] rounded-full border border-hero-line bg-hero-raised text-lg font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            Skip rest
          </button>
        ) : currentExercise && currentSet && !currentSet.completed ? (
          <motion.button
            type="button"
            onClick={completeSet}
            disabled={weightInvalid}
            whileTap={reduce ? undefined : { scale: 0.97 }}
            transition={spring}
            className="flex min-h-[60px] w-full items-center justify-center [@media(max-height:500px)]:min-h-[52px] gap-2 rounded-full bg-hero-silver text-lg font-bold text-ink-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-50"
          >
            <Check aria-hidden="true" className="h-5 w-5" />
            Complete set {currentSetIdx + 1}
          </motion.button>
        ) : null}

        {upNext.length > 0 && (
          <button
            type="button"
            onClick={() => setQueueOpen(true)}
            className="flex min-h-[44px] w-full min-w-0 items-center justify-center gap-1.5 rounded-full text-[15px] font-semibold text-hero-muted"
          >
            <span className="truncate">Up next: {upNext[0].exercise.name}</span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </button>
        )}
      </div>
      </div>

      {/* Exercise queue */}
      <Sheet open={queueOpen} onOpenChange={setQueueOpen} title="Up next" description={`${upNext.length} left after this one`}>
        <div className="divide-y divide-surface-border pb-2">
          {upNext.map((exLog, i) => (
            <div key={exLog.exercise.id} className="flex min-h-[58px] items-center gap-3.5 text-[17px]">
              <span className="w-[18px] shrink-0 font-bold text-slate-500">{currentExIdx + 2 + i}</span>
              <span className="min-w-0 flex-1 truncate font-semibold text-slate-900">{exLog.exercise.name}</span>
              <span className="shrink-0 text-[15px] text-slate-500">{exLog.sets.length} sets</span>
            </div>
          ))}
        </div>
      </Sheet>
    </div>
  )
}
