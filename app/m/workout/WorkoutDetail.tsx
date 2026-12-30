'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Check, ChevronDown } from 'lucide-react'
import type { WorkoutProgram } from '@/types/member-db'
import type { Json } from '@/types/member-db'
import type { LastWeights } from '@/types/progress'
import { Sheet, Stagger, StaggerItem } from '@/components/ui/motion'
import { HeroText, HeroTitle, MemberBody, MemberHero, heroTab, heroTabs } from '@/components/member/MemberHero'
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
  /** The member left the live session without finishing it. */
  onExit: () => void
  /** Home's Start button (?start=1): begin today's session without another tap. */
  autoStart: boolean
  onAutoStarted: () => void
  /** A session for this program is already logged today (India day). */
  doneToday: boolean
  /** Opens the program sheet (the header's title). */
  onOpenPrograms: () => void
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

export default function WorkoutDetail({ program, lastWeights, memberId, mayStart, onLeave, onExit, autoStart, onAutoStarted, doneToday, onOpenPrograms, resumeCard }: Props) {
  // The Indian weekday, worked out per visit: a module constant went stale on a warm server.
  const [TODAY_KEY] = useState(() => formatIST(new Date(), 'EEE'))
  const [activeDay, setActiveDay] = useState<string>(TODAY_KEY)
  const [sessionStarted, setSessionStarted] = useState(false)
  // "Mark as done": the member trained without the phone, so the day is saved as done in one tap.
  // Holds the client_id made when the pop-up opens: a second quick tap on "Yes" re-sends the same workout, not a new one.
  const [confirmSelf, setConfirmSelf] = useState<string | null>(null)
  // Day -> client_id of the self-logged session sent from this screen.
  const [selfIds, setSelfIds] = useState<Record<string, string>>({})
  const unsent = useUnsentWorkouts()
  const [confirmRepeat, setConfirmRepeat] = useState(false)

  // A refused start counts as leaving, so a later Exit does not jump back to Home.
  const startSession = () => { if (mayStart()) setSessionStarted(true); else onLeave() }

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

  const hasExercises = (day: string) => (schedule[day] ?? []).length > 0
  // Days with exercises; today always gets its tab, rest day or not.
  const tabDays = DAYS.some(hasExercises) ? DAYS.filter(d => d === TODAY_KEY || hasExercises(d)) : []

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
    const clientId = confirmSelf
    if (!clientId) return
    setConfirmSelf(null)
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
  const isToday = activeDay === TODAY_KEY
  // Only today's plan counts as "already done"; other days are a deliberate choice.
  const loggedToday = doneToday || !!selfIds[TODAY_KEY]
  const completed = isToday && loggedToday && selfLog !== 'error'
  const otherDay = !isToday && hasExercises(TODAY_KEY)
  const requestStart = () => (isToday && loggedToday ? setConfirmRepeat(true) : startSession())

  // Consumed at once: switching programs remounts this component and must not start again.
  useEffect(() => {
    if (!autoStart) return
    onAutoStarted()
    if (exercises.length > 0) requestStart()
    else onLeave()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the request arrives, not on every render
  }, [autoStart])

  const cancelRepeat = () => { setConfirmRepeat(false); onLeave() }
  const smallAction = 'min-h-[44px] px-4 text-center text-[15px] font-semibold text-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis'

  return (
    <>
      <MemberHero>
        {tabDays.length > 0 && (
          <div className={heroTabs} role="tablist" aria-label="Workout day">
            {tabDays.map(day => (
              <button
                key={day}
                type="button"
                role="tab"
                aria-selected={activeDay === day}
                onClick={() => setActiveDay(day)}
                className={cn(heroTab(activeDay === day), day === TODAY_KEY && 'flex-[1.35]')}
              >
                {day === TODAY_KEY ? 'Today' : day}
              </button>
            ))}
          </div>
        )}
        <HeroTitle className="mt-4 text-[34px] leading-10 [@media(max-height:500px)]:mt-2">
          <button
            type="button"
            onClick={onOpenPrograms}
            aria-haspopup="dialog"
            className="flex min-h-[44px] max-w-full items-center gap-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            <span className="min-w-0 break-words">{program.name}</span>
            <ChevronDown aria-hidden="true" className="mt-1 h-5 w-5 shrink-0" strokeWidth={2.5} />
          </button>
        </HeroTitle>
        <HeroText>
          <strong className="mr-2.5 font-bold text-white">{dayName}</strong>
          {exercises.length === 0
            ? 'Rest day'
            : `${exercises.length} ${exercises.length === 1 ? 'exercise' : 'exercises'}, ${totalSets} ${totalSets === 1 ? 'set' : 'sets'}`}
        </HeroText>
      </MemberHero>

      <MemberBody>
        {resumeCard}

        {exercises.length === 0 ? (
          <div className="py-8 text-center">
            <h2 className="text-[22px] font-bold leading-7 text-slate-900">Rest day</h2>
            <p className="mt-1 text-base text-slate-500">No exercises scheduled for {dayName}.</p>
          </div>
        ) : (
          <>
            {/* Keyed by day so the rows re-enter when the day tab changes */}
            <Stagger key={activeDay} className="divide-y divide-surface-border">
              {exercises.map((ex, i) => {
                const sets = getExerciseSets(ex)
                const reps = [...new Set(sets.map(s => s.reps).filter(Boolean))].join(' / ')
                const last = lastTimeText(lastWeights[normaliseExerciseName(ex.name)])
                return (
                  <StaggerItem key={ex.id}>
                    <div className="flex min-h-[63px] items-center gap-3 py-2">
                      <span className="w-[18px] shrink-0 text-[17px] font-bold tabular-nums text-slate-500">{i + 1}</span>
                      <div className="min-w-0 flex-1 break-words">
                        <p className="text-[17px] font-bold leading-[23px] text-slate-900">{ex.name}</p>
                        <p className="text-[15px] leading-5 text-slate-500">
                          {sets.length > 0 ? `${sets.length} ${sets.length === 1 ? 'set' : 'sets'} of ${reps || '-'}` : ex.target}
                        </p>
                        {ex.notes && <p className="mt-1 text-[13px] italic leading-[18px] text-slate-500">{ex.notes}</p>}
                      </div>
                      {last && (
                        <div className="max-w-[40%] shrink-0 text-right">
                          <p className="text-[19px] font-bold leading-[23px] text-slate-900">
                            {last.replace(/ kg$/, '')} <span className="text-[15px] font-medium text-slate-500">kg</span>
                          </p>
                          <p className="text-[15px] leading-5 text-slate-500">last time</p>
                        </div>
                      )}
                    </div>
                  </StaggerItem>
                )
              })}
            </Stagger>

            {/* Room for the fixed bar below, so the last row can scroll clear of it. */}
            <div aria-hidden="true" className="h-24 [@media(max-height:500px)]:hidden" />
          </>
        )}
      </MemberBody>

      {/* Outside the sheet: its entrance transform would capture a fixed child. White down to the screen edge, so
          rows never show through around the menu. A phone held sideways has no room for it: it scrolls instead. */}
      {exercises.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-10 bg-surface-card pb-[calc(var(--bottom-nav-height)+var(--pwa-safe-bottom,0px)+2rem)] pt-3 [@media(max-height:700px)]:pb-[calc(var(--bottom-nav-height)+var(--pwa-safe-bottom,0px)+1.5rem)] [@media(max-height:500px)]:static [@media(max-height:500px)]:pb-4">
          <div className="page-container">
            {completed ? (
              <p role="status" className="flex min-h-[54px] items-center justify-center gap-2 text-[17px] font-bold text-slate-900">
                <Check aria-hidden="true" className="h-6 w-6 text-emerald-700" strokeWidth={3} />
                Completed today
              </p>
            ) : otherDay ? (
              <button type="button" onClick={() => setActiveDay(TODAY_KEY)} className="pill-btn-outline min-h-[54px]">
                Go to today&apos;s workout
              </button>
            ) : (
              <button type="button" onClick={requestStart} className="pill-btn">
                Start workout
              </button>
            )}

            {selfLog === 'saved' ? (
              <p role="status" className="flex min-h-[44px] flex-wrap items-center justify-center gap-x-1 text-center text-[15px] font-semibold text-emerald-700">
                Marked as completed. <Link href="/m/progress/workouts" className="underline">See your history</Link>
              </p>
            ) : selfEntry && selfLog === 'saving' ? (
              <p role="status" aria-busy="true" className="flex min-h-[44px] items-center justify-center text-center text-[15px] font-semibold text-slate-500">
                Marked as completed. Saving…
              </p>
            ) : selfEntry ? (
              <p role="alert" className="text-center text-[15px] font-semibold text-red-600">
                Not saved yet. {unsentKeptText()}{' '}
                <button type="button" onClick={() => void saveWorkout(selfEntry.payload)} className="min-h-11 px-3 font-bold underline">
                  Retry
                </button>
              </p>
            ) : completed ? (
              <button type="button" onClick={() => setConfirmRepeat(true)} className={cn(smallAction, 'w-full')}>
                Do it again
              </button>
            ) : (
              <div className="flex flex-wrap justify-center">
                {otherDay && (
                  <button type="button" onClick={startSession} className={smallAction}>Train this day instead</button>
                )}
                <button type="button" onClick={() => setConfirmSelf(newClientId())} className={smallAction}>Mark as done</button>
              </div>
            )}
          </div>
        </div>
      )}

      <Sheet
        open={confirmSelf !== null}
        onOpenChange={(open) => { if (!open) setConfirmSelf(null) }}
        title={`Mark ${isToday ? 'today' : dayName}'s workout as completed?`}
        description="All sets are saved as done, without weights. Use this when you trained without the app."
      >
        <div className="grid grid-cols-2 gap-2.5 pt-2">
          <button type="button" onClick={() => setConfirmSelf(null)} className="pill-btn-outline px-3">Cancel</button>
          <button type="button" onClick={markDoneByMyself} className="pill-btn min-h-[50px] px-3 text-base">Yes, mark done</button>
        </div>
      </Sheet>

      <Sheet
        open={confirmRepeat}
        onOpenChange={(open) => { if (!open) cancelRepeat() }}
        title="Already completed today"
        description="You finished today's workout. Want to do it again?"
      >
        <div className="grid grid-cols-2 gap-2.5 pt-2">
          <button type="button" onClick={cancelRepeat} className="pill-btn-outline px-3">Cancel</button>
          <button type="button" onClick={() => { setConfirmRepeat(false); startSession() }} className="pill-btn min-h-[50px] px-3 text-base">Continue</button>
        </div>
      </Sheet>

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
            onBack={() => { setSessionStarted(false); onExit() }}
          />
        </FocusOverlay>
      )}
    </>
  )
}
