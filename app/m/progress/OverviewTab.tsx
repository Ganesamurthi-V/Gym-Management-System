import { useState } from 'react'
import { AlertTriangle, ChevronRight, Dumbbell, Ruler } from 'lucide-react'
import { HeroText, HeroTitle, MemberBody } from '@/components/member/MemberHero'
import { LinkRow } from '@/components/member/Rows'
import { dayNumber, fmtNum, mediumDate, shortDate } from '@/lib/progress/chart'
import { currentPlan, fmtMetric, metricSeries, overviewHero, progressState, weightSeries } from '@/lib/progress/overview'
import { BMI_WARNING_TEXT, planMessage } from '@/lib/progress/plan'
import { buildReport, weighInDue, type MetricKey } from '@/lib/progress/report'
import type { VisitSummary } from '@/lib/progress/visits'
import { cn } from '@/lib/utils'
import type { BodyLog, BodyProfile } from '@/types/progress'
import { BigValue, HeroLine, TabHero } from './HeroLine'

const TRACK_TEXT = { ahead: 'You are ahead of plan', on_track: 'You are on track', behind: 'You are a little behind' } as const

const TITLE = 'text-xl font-bold leading-[26px] tracking-[-0.01em] text-slate-900'
const TEXT = 'text-[15px] leading-5 text-slate-500'
const TRACK_TONE = { ahead: 'text-emerald-700', on_track: 'text-emerald-700', behind: 'text-amber-700' } as const

const TAPE_KEYS: MetricKey[] = ['waist', 'hips', 'chest', 'arm', 'thigh']

/** '10 October'. The year is added only when the date could be read as the wrong one. */
function longDay(date: string, today: string): string {
  const far = Math.abs(dayNumber(date) - dayNumber(today)) > 180 && date.slice(0, 4) !== today.slice(0, 4)
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'long', year: far ? 'numeric' : undefined, timeZone: 'UTC',
  })
}

function BmiWarning() {
  return (
    <p className="flex gap-2.5 text-[15px] leading-[21px] text-amber-700">
      <AlertTriangle aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" />
      <span className="min-w-0">{BMI_WARNING_TEXT}</span>
    </p>
  )
}

function Status({ logs, profile, today, onLog, onSetTarget }: {
  logs: BodyLog[]; profile: BodyProfile; today: string; onLog: () => void; onSetTarget: () => void
}) {
  const state = progressState(logs, profile, today)
  const plan = currentPlan(logs, profile, today)
  const series = weightSeries(logs)
  const last = series[series.length - 1]

  // A plan that needs rethinking (or is finished) gets words and an "Edit goal" button.
  let stacked: { title: string; text: string; edit: string } | null = null
  if (state === 'no_target') {
    stacked = { title: 'Set a target weight', text: 'You get milestones and a weekly plan.', edit: 'Set target' }
  } else if (plan && state !== 'stay_fit') {
    const title =
      state === 'passed' ? 'Time for a new target'
        : state === 'wrong_direction' ? 'Check your target'
          : state === 'reached' ? 'Well done'
            : plan.verdict === 'too_fast' ? 'Your target is too fast'
              : null
    if (title) stacked = { title, text: planMessage(plan, profile.goal), edit: 'Edit goal' }
  }

  if (stacked) {
    return (
      <section className="space-y-4">
        <div>
          <h2 className={TITLE}>{stacked.title}</h2>
          <p className={TEXT}>{stacked.text}</p>
        </div>
        {plan?.bmiWarning && <BmiWarning />}
        <div className="flex gap-2.5">
          <button type="button" onClick={onSetTarget} className="pill-btn-outline px-3">{stacked.edit}</button>
          <button type="button" onClick={onLog} className="pill-btn min-h-[52px] px-3">Log weight</button>
        </div>
      </section>
    )
  }

  const title = state === 'stay_fit' ? 'Keep it going' : plan ? TRACK_TEXT[plan.trackStatus] : 'No weight yet'
  const text = !last
    ? 'Add your first weigh-in'
    : weighInDue(logs, today) ? 'Time for your weekly weigh-in' : `Last weigh-in ${shortDate(last.date)}`
  return (
    <section className="space-y-3">
      {/* The button drops under the words only when they cannot share the line. */}
      <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-3">
        <div className="min-w-[8.5rem] flex-1">
          <h2 className={cn(TITLE, plan && state !== 'stay_fit' && TRACK_TONE[plan.trackStatus])}>{title}</h2>
          <p className={TEXT}>{text}</p>
        </div>
        <button type="button" onClick={onLog} className="pill-btn min-h-[52px] w-auto shrink-0 px-4 xs:px-5">Log weight</button>
      </div>
      {plan?.bmiWarning && <BmiWarning />}
    </section>
  )
}

/** The waist, or the first other tape measure with a value, in words. Opens the Body tab on it. */
function TapeRow({ logs, profile, today, onOpenBody, onMeasure }: {
  logs: BodyLog[]; profile: BodyProfile; today: string; onOpenBody: (key: MetricKey) => void; onMeasure: () => void
}) {
  const rows = buildReport(logs, profile).rows
  const row = TAPE_KEYS.map((k) => rows.find((r) => r.key === k)).find((r) => r?.latest != null)

  let title = 'Add your measurements'
  let detail = 'Waist, hips and more'
  if (row) {
    const since = longDay(metricSeries(logs, profile, row.key)[0].date, today)
    if (row.change == null) {
      title = `${row.label} is ${fmtMetric(row.key, row.latest as number)} ${row.unit}`
      detail = `Measured ${since}`
    } else {
      const size = fmtMetric(row.key, Math.abs(row.change))
      title = size === '0' ? `${row.label} is the same` : `${row.label} is ${size} ${row.unit} ${row.change < 0 ? 'less' : 'more'}`
      detail = `Since ${since}`
    }
  }

  return (
    <button
      type="button" onClick={() => (row ? onOpenBody(row.key) : onMeasure())}
      className="flex min-h-[68px] w-full items-center gap-3 py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emphasis"
    >
      <Ruler aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-slate-900" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold leading-[22px] text-slate-900">{title}</span>
        <span className="block text-[15px] leading-5 text-slate-500">{detail}</span>
      </span>
      <ChevronRight aria-hidden="true" className="h-[17px] w-[17px] shrink-0 text-slate-900" />
    </button>
  )
}

export function OverviewTab({ logs, profile, today, visits, onLog, onSetTarget, onMeasure, onOpenBody }: Readonly<{
  logs: BodyLog[]
  profile: BodyProfile
  today: string
  visits: VisitSummary
  onLog: () => void
  onSetTarget: () => void
  onMeasure: () => void
  onOpenBody: (key: MetricKey) => void
}>) {
  const [picked, setPicked] = useState<string | null>(null)
  const hero = overviewHero(logs, profile, today)
  const series = weightSeries(logs)
  const state = progressState(logs, profile, today)
  const target =
    state === 'active'
      ? { date: profile.targetDate as string, value: profile.targetWeightKg as number }
      : null
  const max = Math.max(1, ...visits.weeks)

  // Falls back to the latest weigh-in when the picked day is gone.
  const found = series.findIndex((p) => p.date === picked)
  const at = found < 0 ? series.length - 1 : found
  const shown = series[at]

  // Right of the big number: where the member stands. With one weigh-in and no target there is nothing to compare.
  let side: { title: string; text: string } | null = series.length > 1 ? hero : null
  if (state === 'active') {
    const date = profile.targetDate as string
    const far = dayNumber(date) - dayNumber(today) > 180
    side = { title: hero.title, text: `Target ${fmtNum(profile.targetWeightKg as number)} kg, ${far ? mediumDate(date) : shortDate(date)}` }
  } else if (state === 'reached' || state === 'passed') side = hero

  function log() {
    setPicked(null)
    onLog()
  }

  return (
    <>
      <TabHero
        head={
          shown ? (
            <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
              <BigValue
                name="Weight" unit="kg" value={fmtNum(shown.value)}
                label={at === series.length - 1 ? `Your weight, ${shortDate(shown.date)}` : shortDate(shown.date)}
              />
              {side && (
                <div className="ml-auto min-w-0 pb-0.5 text-right">
                  <p className="text-base font-bold leading-[22px]">{side.title}</p>
                  <p className="text-[15px] leading-[22px] text-hero-muted">{side.text}</p>
                </div>
              )}
            </div>
          ) : (
            <>
              <HeroTitle>{hero.title}</HeroTitle>
              <HeroText className="mt-0.5">{hero.text}</HeroText>
            </>
          )
        }
      >
        {series.length > 0 && (
          <HeroLine variant="overview" metric="weight" name="Weight" unit="kg" series={series} target={target} selected={at} onSelect={setPicked} />
        )}
      </TabHero>
      <MemberBody>
        <Status logs={logs} profile={profile} today={today} onLog={log} onSetTarget={onSetTarget} />
        <div className="flex items-end gap-[18px] border-t border-surface-border pt-4">
          <p className="shrink-0">
            <span className="block text-4xl font-bold leading-10 tracking-[-0.02em] text-slate-900">{visits.last30}</span>
            <span className="block text-base leading-[22px] text-slate-500">{visits.last30 === 1 ? 'visit' : 'visits'} in 30 days</span>
          </p>
          <div
            role="img"
            aria-label={`Visits per week for the last ${visits.weeks.length} weeks, oldest first: ${visits.weeks.join(', ')}`}
            className="flex h-[62px] min-w-0 flex-1 items-end gap-[5px]"
          >
            {visits.weeks.map((count, i) => (
              // A week with no visits keeps a sliver, so the bar is not simply missing.
              <div
                key={i}
                className={cn('animate-grow-up min-w-0 flex-1 rounded', i === visits.weeks.length - 1 ? 'bg-emphasis' : 'bg-slate-200')}
                style={{ height: `max(4px, ${(count / max) * 100}%)`, animationDelay: `${150 + i * 60}ms` }}
              />
            ))}
          </div>
        </div>
        <div className="divide-y divide-surface-border border-y border-surface-border">
          <TapeRow logs={logs} profile={profile} today={today} onOpenBody={onOpenBody} onMeasure={onMeasure} />
          <LinkRow href="/m/progress/workouts" icon={Dumbbell} title="Workout history" detail="See your past workouts" />
        </div>
      </MemberBody>
    </>
  )
}
