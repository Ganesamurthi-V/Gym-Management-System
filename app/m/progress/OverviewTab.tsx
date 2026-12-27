import { AlertTriangle, Dumbbell } from 'lucide-react'
import { MemberBody } from '@/components/member/MemberHero'
import { LinkRow } from '@/components/member/Rows'
import { shortDate } from '@/lib/progress/chart'
import { currentPlan, fmtChange, lineLayout, metricSeries, overviewHero, progressState, weightSeries } from '@/lib/progress/overview'
import { BMI_WARNING_TEXT, planMessage } from '@/lib/progress/plan'
import { buildReport, weighInDue, type MetricKey } from '@/lib/progress/report'
import type { VisitSummary } from '@/lib/progress/visits'
import { cn } from '@/lib/utils'
import type { BodyLog, BodyProfile } from '@/types/progress'
import { HeroLine, TabHero } from './HeroLine'

const TRACK_TEXT = { ahead: 'You are ahead of plan', on_track: 'You are on track', behind: 'You are a little behind' } as const

const CARD_TITLE = 'text-[19px] font-bold leading-[25px] tracking-[-0.01em] text-slate-900'
const CARD_TEXT = 'mt-px text-[15px] leading-5 text-slate-500'

/** Phone held sideways: the tile becomes a short row, with its picture on the right. */
const TILE =
  'tile flex min-w-0 flex-col gap-3.5 p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis [@media(min-width:768px)_and_(max-height:500px)]:flex-row [@media(min-width:768px)_and_(max-height:500px)]:items-center [@media(min-width:768px)_and_(max-height:500px)]:justify-between'
const TILE_PICTURE = '[@media(min-width:768px)_and_(max-height:500px)]:w-[74px] [@media(min-width:768px)_and_(max-height:500px)]:shrink-0'
const TILE_VALUE = 'block break-words text-[26px] font-semibold leading-[30px] tracking-[-0.02em] text-slate-900'
const TILE_LABEL = 'mt-0.5 block text-[15px] leading-5 text-slate-500'

const TAPE_KEYS: MetricKey[] = ['waist', 'hips', 'chest', 'arm', 'thigh']

function BmiWarning() {
  return (
    <p className="flex gap-2.5 text-[15px] leading-[21px] text-amber-700">
      <AlertTriangle aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" />
      <span className="min-w-0">{BMI_WARNING_TEXT}</span>
    </p>
  )
}

function StatusCard({ logs, profile, today, onLog, onSetTarget }: {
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
      <section className="tile-float space-y-4 p-5">
        <div>
          <h2 className={CARD_TITLE}>{stacked.title}</h2>
          <p className={CARD_TEXT}>{stacked.text}</p>
        </div>
        {plan?.bmiWarning && <BmiWarning />}
        <div className="flex gap-2.5">
          <button type="button" onClick={onSetTarget} className="pill-btn-outline px-3">{stacked.edit}</button>
          <button type="button" onClick={onLog} className="pill-btn min-h-[52px] px-3 text-base">Log weight</button>
        </div>
      </section>
    )
  }

  const title = state === 'stay_fit' ? 'Keep it going' : plan ? TRACK_TEXT[plan.trackStatus] : 'No weight yet'
  const text = !last
    ? 'Add your first weigh-in'
    : weighInDue(logs, today) ? 'Time for your weekly weigh-in' : `Last weigh-in ${shortDate(last.date)}`
  return (
    <section className="tile-float flex min-h-[84px] flex-col justify-center gap-3 py-4 pl-5 pr-4">
      {/* The button drops under the words only when they cannot share the line. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-[7.5rem] flex-1 xs:min-w-[8.5rem]">
          <h2 className={cn(CARD_TITLE, 'text-[17px] leading-[22px] xs:text-[19px] xs:leading-[25px]')}>{title}</h2>
          <p className={CARD_TEXT}>{text}</p>
        </div>
        <button type="button" onClick={onLog} className="pill-btn min-h-[52px] w-auto shrink-0 px-3.5 text-base xs:px-[22px]">Log weight</button>
      </div>
      {plan?.bmiWarning && <BmiWarning />}
    </section>
  )
}

/** Change in the waist, or the first other tape measure with a value. Opens the Body tab on it. */
function TapeTile({ logs, profile, onOpenBody, onMeasure }: {
  logs: BodyLog[]; profile: BodyProfile; onOpenBody: (key: MetricKey) => void; onMeasure: () => void
}) {
  const rows = buildReport(logs, profile).rows
  const row = TAPE_KEYS.map((k) => rows.find((r) => r.key === k)).find((r) => r?.latest != null)
  if (!row) {
    return (
      <button type="button" onClick={onMeasure} className={TILE}>
        <span className="min-w-0">
          <span className={TILE_VALUE}>Measure</span>
          <span className={TILE_LABEL}>waist, hips and more</span>
        </span>
      </button>
    )
  }

  const series = metricSeries(logs, profile, row.key)
  const change = row.change == null ? null : fmtChange(row.key, row.change)
  const name = row.label.toLowerCase()
  return (
    <button type="button" onClick={() => onOpenBody(row.key)} className={TILE}>
      <span className="min-w-0">
        <span className={TILE_VALUE}>
          {change ?? row.latest}
          {change !== 'Same' && <span className="ml-1.5 text-base font-medium leading-none tracking-normal text-slate-500">{row.unit}</span>}
        </span>
        {/* "17 Oct" -> "Oct" */}
        <span className={TILE_LABEL}>{change == null ? name : `${name} since ${shortDate(series[0].date).split(' ')[1]}`}</span>
      </span>
      {change != null && (
        <span aria-hidden="true" className={cn('block w-full px-0.5 py-0.5 text-slate-900', TILE_PICTURE)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="animate-draw-right block h-[38px] w-full overflow-visible">
            <polyline
              points={lineLayout(series).points.map((p) => `${p.x},${p.y}`).join(' ')} vectorEffect="non-scaling-stroke"
              fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
            />
          </svg>
        </span>
      )}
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
  const hero = overviewHero(logs, profile, today)
  const series = weightSeries(logs)
  const target =
    progressState(logs, profile, today) === 'active'
      ? { date: profile.targetDate as string, value: profile.targetWeightKg as number }
      : null
  const max = Math.max(1, ...visits.weeks)

  return (
    <>
      <TabHero title={hero.title} text={hero.text}>
        {series.length > 0 && <HeroLine variant="overview" metric="weight" name="Weight" unit="kg" series={series} target={target} />}
      </TabHero>
      <MemberBody overlap className="md:grid md:grid-cols-2 md:items-start">
        <div className="flex min-w-0 flex-col gap-3.5">
          <StatusCard logs={logs} profile={profile} today={today} onLog={onLog} onSetTarget={onSetTarget} />
        </div>
        <div className="flex min-w-0 flex-col gap-3.5">
          <div className="grid grid-cols-2 gap-3.5">
            <div className={TILE}>
              <p className="min-w-0">
                <span className={TILE_VALUE}>{visits.last30}</span>
                <span className={TILE_LABEL}>{visits.last30 === 1 ? 'visit' : 'visits'} in 30 days</span>
              </p>
              <div
                role="img"
                aria-label={`Visits per week for the last ${visits.weeks.length} weeks, oldest first: ${visits.weeks.join(', ')}`}
                className={cn('flex h-11 items-end gap-[5px]', TILE_PICTURE)}
              >
                {visits.weeks.map((count, i) => (
                  // A week with no visits keeps a sliver, so the bar is not simply missing.
                  <div
                    key={i}
                    className={cn('animate-grow-up min-w-0 flex-1 rounded', i === visits.weeks.length - 1 ? 'bg-emphasis' : 'bg-slate-300')}
                    style={{ height: `max(4px, ${(count / max) * 100}%)`, animationDelay: `${150 + i * 60}ms` }}
                  />
                ))}
              </div>
            </div>
            <TapeTile logs={logs} profile={profile} onOpenBody={onOpenBody} onMeasure={onMeasure} />
          </div>
          <div className="tile">
            <LinkRow href="/m/progress/workouts" icon={Dumbbell} title="Workout history" />
          </div>
        </div>
      </MemberBody>
    </>
  )
}
