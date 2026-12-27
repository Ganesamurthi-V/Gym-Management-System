'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, ChevronDown } from 'lucide-react'
import type { WorkoutProgram } from '@/types/member-db'
import type { LastWeights } from '@/types/progress'
import { MY_PROGRAM_COOKIE } from '@/lib/member/todays-workout'
import { istDateOf, shortDate } from '@/lib/progress/chart'
import { cn } from '@/lib/utils'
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
}

export default function WorkoutClient({ memberId, programs, lastWeights, openProgramId, myProgramId, doneToday }: Props) {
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
  const loadDraft = () => setDraft(readDraft(memberId))
  useEffect(() => setDraft(readDraft(memberId)), [memberId])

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
    loadDraft()
  }

  const program = programs.find(p => p.id === pickedId) ?? programs[0]

  function chooseForMe(id: string) {
    setMineId(id)
    try {
      document.cookie = `${MY_PROGRAM_COOKIE}=${id}; path=/m; max-age=31536000; samesite=lax`
    } catch { /* cookies blocked: the choice just does not persist */ }
    // Home reads the cookie on the server; refresh so its Start workout card follows the choice.
    router.refresh()
  }

  const switcher = (
    <button
      type="button"
      onClick={() => setSheetOpen(true)}
      aria-haspopup="dialog"
      className="mt-3.5 flex h-11 max-w-full items-center gap-2 rounded-full border border-hero-line px-4 text-[15px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
    >
      <span className="truncate">{program.name}</span>
      <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0" />
    </button>
  )

  const resumeCard = draft && (
    <section className="mb-4 mt-1 rounded-[24px] bg-hero-raised p-4">
      <h2 className="text-[17px] font-bold leading-[23px] text-white">Workout in progress</h2>
      <p className="mt-0.5 break-words text-[15px] leading-[21px] text-hero-muted">
        {[draft.programName, draft.dayLabel && `${draft.dayLabel} plan`, shortDate(istDateOf(draft.startedAt))].filter(Boolean).join(', ')}. {draftProgress(draft).done} of {draftProgress(draft).total} sets done.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setResuming(true)}
          className="min-h-[44px] rounded-full bg-white px-4 text-base xs:px-5 font-bold text-ink-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Continue workout
        </button>
        <button
          type="button"
          onClick={() => { if (window.confirm('Delete this unfinished workout?')) discard() }}
          className="min-h-[44px] rounded-full px-3 text-base font-semibold text-hero-silver focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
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
            onBack={leaveSession}
          />
        </FocusOverlay>
      )}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen} title="Your programs" description="Pick the plan to follow.">
        <div className="space-y-3 pb-2">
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
                className={cn('rounded-3xl border px-[18px] py-4', current ? 'border-emphasis ring-1 ring-emphasis' : 'border-surface-border')}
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
                {canChoose && (
                  <div className="mt-3">
                    {isMine ? (
                      <span className="inline-flex h-[30px] items-center rounded-full bg-slate-100 px-3 text-sm font-semibold text-slate-900">My program</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => chooseForMe(prog.id)}
                        className="min-h-[44px] rounded-full border border-emphasis px-[18px] text-[15px] font-bold text-slate-900"
                      >
                        Make this my program
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </Sheet>

      {/* Keyed by program so the selected day and the "Do it by myself" state reset when switching */}
      <WorkoutDetail
        key={program.id} program={program} lastWeights={lastWeights} memberId={memberId} mayStart={mayStart} onLeave={loadDraft}
        doneToday={doneToday.includes(program.name)} switcher={switcher} resumeCard={resumeCard}
      />
    </>
  )
}
