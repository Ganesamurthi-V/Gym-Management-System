'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check } from 'lucide-react'
import type { WorkoutProgram } from '@/types/member-db'
import type { LastWeights } from '@/types/progress'
import { MY_PROGRAM_COOKIE } from '@/lib/member/todays-workout'
import { istDateOf, shortDate } from '@/lib/progress/chart'
import { cn, formatIST, todayIST } from '@/lib/utils'
import { Sheet } from '@/components/ui/motion'
import FocusOverlay from './FocusOverlay'
import WorkoutDetail from './WorkoutDetail'
import WorkoutSession from './WorkoutSession'
import { clearDraft, draftProgress, readDraft, type SessionDraft } from './sessionDraft'

interface Props {
  memberId: string
  programs: WorkoutProgram[]
  lastWeights: LastWeights
  /** Program to open straight away (from the home screen's Start workout). */
  openProgramId?: string
  /** Program the member made "My program", when several are assigned. */
  myProgramId?: string
  /** Program names with a session logged today (India day). */
  doneToday: string[]
  /** Opened by Home's Start button (?start=1). */
  startNow?: boolean
}

export default function WorkoutClient({ memberId, programs, lastWeights, openProgramId, myProgramId, doneToday, startNow }: Props) {
  const router = useRouter()
  // Only meaningful with 2+ programs; a stale id (unassigned program) simply matches nothing.
  const [mineId, setMineId] = useState<string | undefined>(myProgramId)
  const [prevMyProgramId, setPrevMyProgramId] = useState(myProgramId)
  if (myProgramId !== prevMyProgramId) {
    setPrevMyProgramId(myProgramId)
    setMineId(myProgramId)
  }
  const canChoose = programs.length > 1
  // Which program is shown: ?program=, else the "My program" pick, else the first. The tab opens on the plan itself.
  const [pickedId, setPickedId] = useState<string | undefined>(
    () => programs.find(p => p.id === openProgramId)?.id ?? programs.find(p => p.id === myProgramId)?.id,
  )
  const [sheetOpen, setSheetOpen] = useState(false)
  // Read after mount: the server does not have it.
  const [draft, setDraft] = useState<SessionDraft | null>(null)
  const [resuming, setResuming] = useState(false)
  // Set by ?start=1: Exit then returns to Home, where the session was started from.
  const [fromHome, setFromHome] = useState(false)
  const [autoStart, setAutoStart] = useState(false)
  useEffect(() => {
    const kept = readDraft(memberId)
    setDraft(kept)
    if (!startNow) return
    // Drop `start` so a refresh does not start again. Deferred: on a full load this runs before the router
    // has hooked into history.
    setTimeout(() => {
      const url = new URL(window.location.href)
      url.searchParams.delete('start')
      window.history.replaceState(null, '', url)
    })
    setFromHome(true)
    const shown = programs.find(p => p.id === openProgramId) ?? programs.find(p => p.id === myProgramId) ?? programs[0]
    // Only today's own workout is picked up again; an older one asks first (`mayStart`).
    const isTodays = kept?.programName === shown.name && kept.dayLabel === formatIST(new Date(), 'EEE') && istDateOf(kept.startedAt) === todayIST()
    if (isTodays) setResuming(true)
    else setAutoStart(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit; a later refresh must not restart
  }, [memberId])

  function discard() {
    clearDraft(memberId)
    setDraft(null)
  }
  function mayStart() {
    if (!draft) return true
    if (!window.confirm('You have a workout in progress. Delete it and start a new one?')) return false
    discard()
    return true
  }
  function leaveSession() {
    setResuming(false)
    setFromHome(false)
    setDraft(readDraft(memberId))
  }
  function exitSession() {
    leaveSession()
    if (fromHome) router.replace('/m/home')
  }

  const program = programs.find(p => p.id === pickedId) ?? programs[0]

  function chooseForMe(id: string) {
    setMineId(id)
    // Choosing it also shows it.
    setPickedId(id)
    setSheetOpen(false)
    try {
      document.cookie = `${MY_PROGRAM_COOKIE}=${id}; path=/m; max-age=31536000; samesite=lax`
    } catch { /* cookies blocked: the choice just does not persist */ }
    // Home reads the cookie on the server; refresh so its Start workout card follows the choice.
    router.refresh()
  }

  const resumeCard = draft && (
    <section className="tint">
      <h2 className="text-[19px] font-bold leading-[25px] text-slate-900">Workout in progress</h2>
      <p className="mt-0.5 break-words text-[15px] leading-[21px] text-slate-500">
        {[draft.programName, draft.dayLabel && `${draft.dayLabel} plan`, shortDate(istDateOf(draft.startedAt))].filter(Boolean).join(', ')}. {draftProgress(draft).done} of {draftProgress(draft).total} sets done.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => setResuming(true)} className="pill-btn min-h-[48px] w-auto px-5 text-base">
          Continue workout
        </button>
        <button
          type="button"
          onClick={() => { if (window.confirm('Delete this unfinished workout?')) discard() }}
          className="min-h-[48px] rounded-[14px] px-3 text-base font-semibold text-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis"
        >
          Discard
        </button>
      </div>
    </section>
  )

  return (
    <>
      {draft && resuming && (
        <FocusOverlay>
          <WorkoutSession
            programName={draft.programName}
            dayLabel={draft.dayLabel}
            exercises={draft.log.map(ex => ex.exercise)}
            lastWeights={lastWeights}
            memberId={memberId}
            resume={draft}
            onFinish={leaveSession}
            onBack={exitSession}
          />
        </FocusOverlay>
      )}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen} title="Your programs" description="Pick the plan to follow.">
        <div className="space-y-3">
          {programs.map(prog => {
            const current = prog.id === program.id
            const isMine = mineId === prog.id
            const facts = [
              `${prog.duration} weeks`,
              prog.frequency ? `${prog.frequency} days a week` : null,
              prog.difficulty,
            ].filter(Boolean).join(', ')
            const aim = [prog.goal, prog.target_audience].filter(Boolean).join(', ')
            return (
              <div
                key={prog.id}
                className={cn('rounded-2xl border px-4 py-3.5', current ? 'border-emphasis ring-1 ring-emphasis' : 'border-surface-border')}
              >
                <button
                  type="button"
                  onClick={() => { setPickedId(prog.id); setSheetOpen(false) }}
                  aria-pressed={current}
                  className="block min-h-[44px] w-full break-words text-left"
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-lg font-bold leading-[25px] text-slate-900">{prog.name}</span>
                    {current && <Check aria-label="Current program" className="mt-0.5 h-5 w-5 shrink-0 text-slate-900" />}
                  </span>
                  <span className="block text-[15px] leading-[21px] text-slate-500">{facts}</span>
                  {aim && <span className="block text-[15px] leading-[21px] text-slate-500">{aim}</span>}
                  {prog.summary && <span className="mt-2 block text-[15px] leading-[21px] text-slate-500">{prog.summary}</span>}
                </button>
                {canChoose && (isMine ? (
                  <p className="mt-2 text-[15px] font-bold text-slate-900">My program</p>
                ) : (
                  <button type="button" onClick={() => chooseForMe(prog.id)} className="pill-btn-outline mt-3 min-h-[48px] w-auto px-5 text-[15px]">
                    Make this my program
                  </button>
                ))}
              </div>
            )
          })}
        </div>
        <button type="button" onClick={() => setSheetOpen(false)} className="pill-btn mx-auto mt-4 min-h-[44px] w-auto px-7 text-[15px]">
          Close
        </button>
      </Sheet>

      {/* Keyed by program so the selected day and the "Mark as done" state reset when switching */}
      <WorkoutDetail
        key={program.id} program={program} lastWeights={lastWeights} memberId={memberId} mayStart={mayStart} onLeave={leaveSession}
        onExit={exitSession} autoStart={autoStart} onAutoStarted={() => setAutoStart(false)}
        doneToday={doneToday.includes(program.name)} onOpenPrograms={() => setSheetOpen(true)} resumeCard={resumeCard}
      />
    </>
  )
}
