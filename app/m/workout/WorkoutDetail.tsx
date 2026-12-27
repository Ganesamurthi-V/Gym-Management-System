'use client'

import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, RotateCcw } from 'lucide-react'
import type { WorkoutProgram } from '@/types/member-db'
import type { Json } from '@/types/member-db'
import type { LastWeights } from '@/types/progress'
import { Stagger, StaggerItem } from '@/components/ui/motion'
import { HeroText, HeroTitle, MemberBody, MemberHero, heroChip } from '@/components/member/MemberHero'
import { cn, formatIST } from '@/lib/utils'
import { normaliseExerciseName } from '@/types/progress'
import FocusOverlay from './FocusOverlay'
import { isWorkoutSaved, saveWorkout, unsentKeptText, useUnsentWorkouts } from './outbox'
import { DAY_NAMES } from './WorkoutComplete'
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
  /** The program switcher pill, shown in the header panel. */
  switcher: React.ReactNode
  /** The unfinished workout kept on this phone, if any. */
  resumeCard: React.ReactNode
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

export default function WorkoutDetail({ program, lastWeights, memberId, mayStart, onLeave, doneToday, switcher, resumeCard }: Props) {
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

  const dayName = DAY_NAMES[activeDay] ?? activeDay

  return (
    <>
      <MemberHero overlap={exercises.length > 0}>
        {resumeCard}
        {/* Day strip: today preselected */}
        {activeDays.length > 0 && (
          <div className="mt-1 flex gap-1 overflow-x-auto xs:gap-1.5" role="tablist" aria-label="Workout day">
            {activeDays.map(day => (
              <button
                key={day}
                type="button"
                role="tab"
                aria-selected={activeDay === day}
                onClick={() => setActiveDay(day)}
                className={cn(
                  heroChip(activeDay === day),
                  'min-w-9 flex-1 flex-col px-0 leading-4',
                  day === TODAY_KEY && activeDay !== day && 'ring-1 ring-inset ring-white',
                )}
              >
                {day}
                {day === TODAY_KEY && <span className="text-[11px] font-medium leading-4 xs:text-[13px]">Today</span>}
              </button>
            ))}
          </div>
        )}
        <div className="md:flex md:items-end md:justify-between md:gap-6">
          <div className="min-w-0">
            <HeroTitle className="mt-6 text-[34px] leading-10 [@media(max-height:500px)]:mt-2">{exercises.length === 0 ? 'Rest day' : dayName}</HeroTitle>
            <HeroText className="mt-0.5">
              {exercises.length === 0
                ? `No exercises scheduled for ${dayName}.`
                : `${exercises.length} ${exercises.length === 1 ? 'exercise' : 'exercises'}, ${totalSets} ${totalSets === 1 ? 'set' : 'sets'}`}
            </HeroText>
          </div>
          <div className="min-w-0 md:max-w-[50%]">{switcher}</div>
        </div>
      </MemberHero>

      {exercises.length > 0 && (
        <MemberBody overlap>
          {/* Keyed by day so the rows re-enter when the day chip changes */}
          <div className="tile-float px-5 py-1.5">
            <Stagger key={activeDay} className="divide-y divide-surface-border">
              {exercises.map(ex => {
                const sets = getExerciseSets(ex)
                const reps = [...new Set(sets.map(s => s.reps).filter(Boolean))].join(' / ')
                const last = lastTimeText(lastWeights[normaliseExerciseName(ex.name)])
                return (
                  <StaggerItem key={ex.id}>
                    <div className="flex min-h-[68px] items-center justify-between gap-3 py-3">
                      <div className="min-w-0 flex-1 break-words">
                        <p className="text-[17px] font-semibold leading-[23px] text-slate-900">{ex.name}</p>
                        <p className="text-sm leading-[19px] text-slate-500">
                          {sets.length > 0 ? `${sets.length} ${sets.length === 1 ? 'set' : 'sets'} of ${reps || '-'}` : ex.target}
                        </p>
                        {ex.notes && <p className="mt-1 text-[13px] italic leading-[18px] text-slate-500">{ex.notes}</p>}
                      </div>
                      {last && (
                        <div className="max-w-[45%] shrink-0 text-right">
                          <p className="text-[17px] font-semibold leading-[23px] text-slate-900">
                            {last.replace(/ kg$/, '')} <span className="text-sm font-medium text-slate-500">kg</span>
                          </p>
                          <p className="text-sm leading-[19px] text-slate-500">last time</p>
                        </div>
                      )}
                    </div>
                  </StaggerItem>
                )
              })}
            </Stagger>
          </div>

          {/* Sticky so it stays reachable on long days; offset clears the floating bottom nav */}
          {/* Sideways it moves into the space right of the menu, so it does not cover the only rows in view. */}
          <div className="sticky bottom-[calc(var(--bottom-nav-height)+var(--pwa-safe-bottom))] z-10 [@media(max-height:500px)_and_(min-width:768px)]:bottom-[calc(var(--pwa-safe-bottom,0px)+0.5rem)] [@media(max-height:500px)_and_(min-width:768px)]:ml-auto [@media(max-height:500px)_and_(min-width:768px)]:mr-[calc(20rem-50vw)] [@media(max-height:500px)_and_(min-width:768px)]:w-[min(11rem,calc(50vw-16rem))]">
            <button
              type="button"
              // Only today's plan counts as "already done"; other days are a deliberate choice.
              onClick={() => ((doneToday || selfIds[TODAY_KEY]) && activeDay === TODAY_KEY ? setConfirmRepeat(true) : startSession())}
              className="pill-btn min-h-[58px] text-lg [@media(max-height:500px)_and_(min-width:768px)]:px-2 [@media(max-height:500px)_and_(min-width:768px)]:text-base"
            >
              Start workout
            </button>
          </div>

          {selfLog === 'saved' ? (
            <p role="status" className="-mt-2 flex min-h-[44px] flex-wrap items-center justify-center gap-x-1 text-center text-[15px] font-semibold text-emerald-600">
              Marked as completed. <Link href="/m/progress/workouts" className="underline">See your history</Link>
            </p>
          ) : selfEntry && selfLog === 'saving' ? (
            <p role="status" aria-busy="true" className="-mt-2 flex min-h-[44px] items-center justify-center text-center text-[15px] font-semibold text-slate-500">
              Marked as completed. Saving…
            </p>
          ) : selfEntry ? (
            <p role="alert" className="text-center text-[15px] font-semibold text-red-600">
              Not saved yet. {unsentKeptText()}{' '}
              <button type="button" onClick={() => void saveWorkout(selfEntry.payload)} className="min-h-11 px-3 font-bold underline">
                Retry
              </button>
            </p>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmSelf(true)}
              className="-mt-2 min-h-[44px] w-full text-center text-[15px] font-semibold text-slate-500"
            >
              Do it by myself
            </button>
          )}

          {/* Portalled so the blur covers the top bar and bottom nav too. */}
          {typeof document !== 'undefined' && createPortal(
            <AnimatePresence>
              {confirmSelf && (
                <motion.div
                  exit={{ opacity: 0, pointerEvents: 'none' }}
                  transition={{ duration: 0.2 }}
                  className="modal-overlay fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[rgba(10,11,12,0.62)] p-5 backdrop-blur-md"
                  onClick={() => setConfirmSelf(false)}
                  onKeyDown={(e) => { if (e.key === 'Escape') setConfirmSelf(false) }}
                >
                  <div
                    role="dialog" aria-modal="true" aria-labelledby="self-log-title"
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-sm rounded-[28px] bg-surface px-5 pb-5 pt-7 text-center shadow-2xl"
                  >
                    <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emphasis text-emphasis-fg">
                      <Check aria-hidden="true" className="h-8 w-8" />
                    </span>
                    <p id="self-log-title" className="mt-4 text-[22px] font-bold leading-7 text-slate-900">Mark today&apos;s workout as completed?</p>
                    <p className="mt-2 text-base leading-[23px] text-slate-500">
                      All sets are saved as done, without weights. Use this when you trained without the app.
                    </p>
                    <div className="mt-[22px] grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        autoFocus
                        onClick={() => setConfirmSelf(false)}
                        className="pill-btn-outline px-3"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={markDoneByMyself}
                        className="pill-btn min-h-[52px] px-3 text-base"
                      >
                        Mark done
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>,
            document.body,
          )}
        </MemberBody>
      )}

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {confirmRepeat && (
            <motion.div
              exit={{ opacity: 0, pointerEvents: 'none' }}
              transition={{ duration: 0.2 }}
              className="modal-overlay fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[rgba(10,11,12,0.62)] p-5 backdrop-blur-md"
              onClick={() => setConfirmRepeat(false)}
              onKeyDown={(e) => { if (e.key === 'Escape') setConfirmRepeat(false) }}
            >
              <div
                role="dialog" aria-modal="true" aria-labelledby="repeat-title"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-[28px] bg-surface px-5 pb-5 pt-7 text-center shadow-2xl"
              >
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emphasis text-emphasis-fg">
                  <RotateCcw aria-hidden="true" className="h-8 w-8" />
                </span>
                <p id="repeat-title" className="mt-4 text-[22px] font-bold leading-7 text-slate-900">Already completed today</p>
                <p className="mt-2 text-base leading-[23px] text-slate-500">You finished today&apos;s workout. Want to do it again?</p>
                <div className="mt-[22px] grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setConfirmRepeat(false)}
                    className="pill-btn-outline px-3"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => { setConfirmRepeat(false); startSession() }}
                    className="pill-btn min-h-[52px] px-3 text-base"
                  >
                    Continue
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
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
    </>
  )
}
