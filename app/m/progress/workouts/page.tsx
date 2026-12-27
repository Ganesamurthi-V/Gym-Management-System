import { ChevronDown } from 'lucide-react'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { getRecentSessions } from '@/lib/member/progress-data'
import { Stagger, StaggerItem } from '@/components/ui/motion'
import { HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { fmtNum, formatDuration, istDateOf, longDate } from '@/lib/progress/chart'

export default async function WorkoutHistoryPage() {
  // Throws on a failed query on purpose: an error must not render as "no workouts".
  const sessions = await getRecentSessions()

  return (
    <>
      <MemberTopBar variant="sub" title="Workout history" backHref="/m/workout" backLabel="Back to workout" />
      <MemberHero>
        <HeroTitle className="mt-0.5">Your past workouts</HeroTitle>
      </MemberHero>
      <MemberBody>
      {sessions.length === 0 ? (
        <p className="tile p-[18px] text-base text-slate-500">
          No workouts saved yet. Finish a guided workout and it appears here.
        </p>
      ) : (
        <Stagger className="space-y-3.5">
          {sessions.map((s) => (
            <StaggerItem key={s.id}>
              <details className="tile group px-[18px] py-4">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3">
                  <div className="min-w-0 break-words">
                    <p className="text-sm leading-5 text-slate-500">{longDate(istDateOf(s.startedAt))}</p>
                    <p className="text-lg font-bold leading-[25px] text-slate-900">{s.programName} · {s.dayLabel}</p>
                    <p className="text-[15px] leading-[21px] text-slate-500">
                      {[
                        s.durationSeconds > 0 ? formatDuration(s.durationSeconds) : null,
                        `${s.completedSets} of ${s.totalSets} sets`,
                        s.volumeKg > 0 ? `${fmtNum(s.volumeKg)} kg` : null,
                      ].filter(Boolean).join(', ')}
                    </p>
                  </div>
                  <ChevronDown className="h-5 w-5 shrink-0 text-slate-600 transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="mt-3 space-y-3 border-t border-surface-border pt-3">
                  {s.exercises.map((ex, i) => {
                    const done = ex.sets.filter((x) => x.done)
                    return (
                      <div key={i}>
                        <p className="break-words text-base font-semibold leading-[22px] text-slate-900">{ex.name}</p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {done.length === 0 ? (
                            <span className="text-sm text-slate-500">No sets completed</span>
                          ) : (
                            done.map((x, j) => (
                              <span key={j} className="inline-flex min-h-[30px] items-center rounded-full bg-slate-100 px-3 text-sm font-medium text-slate-900">
                                {x.weightKg != null ? `${fmtNum(x.weightKg)} kg` : 'Bodyweight'} × {x.reps ?? '-'}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </details>
            </StaggerItem>
          ))}
        </Stagger>
      )}
      </MemberBody>
    </>
  )
}
