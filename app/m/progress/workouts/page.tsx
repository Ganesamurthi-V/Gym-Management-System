import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ChevronDown } from 'lucide-react'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { getLoggedPrograms, getSessionsPage, SESSIONS_PER_PAGE } from '@/lib/member/progress-data'
import { Stagger, StaggerItem } from '@/components/ui/motion'
import { HeroTitle, MemberBody, MemberHero, heroTab, heroTabs, pageChip } from '@/components/member/MemberHero'
import { fmtNum, formatDuration, istDateOf } from '@/lib/progress/chart'
import { addDays } from '@/lib/gamification/periods'
import { cn, todayIST } from '@/lib/utils'
import type { SessionExerciseRecord, WorkoutSessionSummary } from '@/types/progress'

const RANGES = [
  { value: '7', label: '7 days', days: 7 },
  { value: '30', label: '30 days', days: 30 },
  { value: 'all', label: 'All time', days: undefined },
]

function historyHref(range: string, workout: string | undefined, page = 1): string {
  const query = new URLSearchParams()
  if (range !== 'all') query.set('range', range)
  if (workout) query.set('workout', workout)
  if (page > 1) query.set('page', String(page))
  const text = query.toString()
  return `/m/progress/workouts${text ? `?${text}` : ''}`
}

/** 'Yesterday, 29 December'. The year is added only when it is not this one. */
function dayTitle(date: string, today: string): string {
  const at = new Date(`${date}T00:00:00Z`)
  const format = (o: Intl.DateTimeFormatOptions) => at.toLocaleDateString('en-GB', { timeZone: 'UTC', ...o })
  const day = date === today ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : format({ weekday: 'long' })
  return `${day}, ${format({ day: 'numeric', month: 'long', year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })}`
}

function summaryText(s: WorkoutSessionSummary): string {
  return [
    s.durationSeconds > 0 ? formatDuration(s.durationSeconds) : null,
    s.completedSets === s.totalSets ? `${s.totalSets} sets` : `${s.completedSets} of ${s.totalSets} sets`,
    s.volumeKg > 0 ? `${Math.round(s.volumeKg).toLocaleString('en-IN')} kg` : null,
  ].filter(Boolean).join(', ')
}

/** One line for each run of equal sets: '110 kg x 5, 3 sets'. */
function setLines(exercise: SessionExerciseRecord): string[] {
  const runs: { text: string; count: number }[] = []
  for (const set of exercise.sets) {
    if (!set.done) continue
    const weight = set.weightKg != null ? `${fmtNum(set.weightKg)} kg` : 'Bodyweight'
    const text = set.reps != null ? `${weight} x ${set.reps}` : weight
    const last = runs[runs.length - 1]
    if (last?.text === text) last.count++
    else runs.push({ text, count: 1 })
  }
  return runs.map((r) => `${r.text}, ${r.count} ${r.count === 1 ? 'set' : 'sets'}`)
}

function PageLink({ href, children }: Readonly<{ href: string | null; children: string }>) {
  const shape = 'flex min-h-[44px] items-center px-2.5 font-semibold'
  return href
    ? <Link href={href} prefetch scroll={false} className={cn(shape, 'text-slate-900')}>{children}</Link>
    : <span aria-disabled="true" className={cn(shape, 'text-slate-500 opacity-50')}>{children}</span>
}

export default async function WorkoutHistoryPage({ searchParams }: { searchParams: Promise<{ range?: string; workout?: string; page?: string }> }) {
  const params = await searchParams
  const range = RANGES.find((r) => r.value === params.range) ?? RANGES[2]
  const asked = Number(params.page)
  const page = Number.isSafeInteger(asked) && asked >= 1 && asked <= 10_000 ? asked : 1
  const named = typeof params.workout === 'string' && params.workout ? params.workout : undefined

  // Both throw on a failed query on purpose: an error must not render as "no workouts".
  const [logged, first] = await Promise.all([
    getLoggedPrograms(),
    getSessionsPage({ days: range.days, program: named, page }),
  ])
  // A name with results is real even when it is too old for the list.
  const workout = named && (logged.includes(named) || first.total > 0) ? named : undefined
  const programs = [...new Set([...logged, workout])].filter((p) => !!p)
  // A workout the member never logged means no filter, so ask again without it.
  const { sessions, total } = named && !workout ? await getSessionsPage({ days: range.days, page }) : first
  // A page past the end (an old link): back to the newest.
  if (page > 1 && sessions.length === 0) redirect(historyHref(range.value, workout))

  const pages = Math.ceil(total / SESSIONS_PER_PAGE)
  const from = (page - 1) * SESSIONS_PER_PAGE + 1
  const today = todayIST()

  return (
    <>
      <MemberTopBar variant="sub" title="Workout history" backHref="/m/progress" backLabel="Back to progress" />
      <MemberHero>
        <HeroTitle className="mt-0.5">Your past workouts</HeroTitle>
        <nav aria-label="When" className={cn(heroTabs, 'mt-3.5')}>
          {RANGES.map((r) => (
            <Link key={r.value} href={historyHref(r.value, workout)} prefetch scroll={false} aria-current={r === range ? 'true' : undefined} className={heroTab(r === range)}>
              {r.label}
            </Link>
          ))}
        </nav>
      </MemberHero>
      <MemberBody>
        {logged.length === 0 ? (
          <p className="py-6 text-center text-slate-500">No workouts saved yet. Finish a guided workout and it appears here.</p>
        ) : (
          <>
            {programs.length > 1 && (
              <nav aria-label="Which workout" className="flex flex-wrap gap-2">
                {[undefined, ...programs].map((p) => (
                  <Link key={p ?? ''} href={historyHref(range.value, p)} prefetch scroll={false} aria-current={p === workout ? 'true' : undefined} className={cn(pageChip(p === workout), 'max-w-full')}>
                    <span className="truncate">{p ?? 'All'}</span>
                  </Link>
                ))}
              </nav>
            )}

            {sessions.length === 0 ? (
              <div className="py-4 text-center">
                <p className="text-slate-500">No workouts match. Try another time or workout.</p>
                <Link href={historyHref('all', undefined)} scroll={false} className="inline-flex min-h-[44px] items-center px-3 font-bold text-slate-900 underline">
                  Show all
                </Link>
              </div>
            ) : (
              <>
                <div role="status" className="flex items-baseline justify-between gap-3">
                  <h2 className="text-[19px] font-bold leading-[26px] text-slate-900">{total} {total === 1 ? 'workout' : 'workouts'}</h2>
                  {pages > 1 && (
                    <p className="text-slate-500">Showing {from}{sessions.length > 1 ? ` to ${from + sessions.length - 1}` : ''}</p>
                  )}
                </div>

                <Stagger className="-mt-2">
                  {sessions.map((s) => (
                    <StaggerItem key={s.id}>
                      <details className="group border-b border-surface-border">
                        <summary className="flex min-h-[84px] cursor-pointer list-none items-center justify-between gap-3 py-2 [&::-webkit-details-marker]:hidden">
                          <span className="block min-w-0 break-words">
                            <span className="block text-[15px] leading-5 text-slate-500">{dayTitle(istDateOf(s.startedAt), today)}</span>
                            <span className="block text-[19px] font-bold leading-[25px] text-slate-900">{[s.programName, s.dayLabel].filter(Boolean).join(' · ')}</span>
                            <span className="block text-[15px] leading-5 text-slate-900">{summaryText(s)}</span>
                          </span>
                          <ChevronDown className="h-5 w-5 shrink-0 text-slate-900 transition-transform group-open:rotate-180" aria-hidden="true" />
                        </summary>
                        <div className="mb-4 rounded-xl bg-slate-100 px-3.5 py-2">
                          {s.exercises.map((ex, i) => {
                            const lines = setLines(ex)
                            return (
                              <div key={i} className="break-words py-[5px]">
                                <p className="font-bold text-slate-900">{ex.name}</p>
                                {(lines.length ? lines : ['No sets completed']).map((line, j) => (
                                  <p key={j} className="text-slate-500">{line}</p>
                                ))}
                              </div>
                            )
                          })}
                        </div>
                      </details>
                    </StaggerItem>
                  ))}
                </Stagger>

                {pages > 1 && (
                  <nav aria-label="Pages" className="-my-2 flex items-center justify-center gap-1.5 text-sm">
                    <PageLink href={page > 1 ? historyHref(range.value, workout, page - 1) : null}>Previous</PageLink>
                    <span className="whitespace-nowrap text-slate-500">{page} of {pages}</span>
                    <PageLink href={page < pages ? historyHref(range.value, workout, page + 1) : null}>Next</PageLink>
                  </nav>
                )}
              </>
            )}
          </>
        )}
      </MemberBody>
    </>
  )
}
