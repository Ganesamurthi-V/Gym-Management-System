/** What the Progress tabs show, worked out from the saved entries. Pure; dates are IST 'YYYY-MM-DD'. */
import { dayNumber, fmtNum, mediumDate, scaleX, scaleY, shortDate, type Point } from '@/lib/progress/chart'
import { buildPlan, buildStructuredPlan, planMessage, type Plan, type PlanInput, type StructuredPlan } from '@/lib/progress/plan'
import { bmiCategory, metricValue, type MetricKey, type ReportRow } from '@/lib/progress/report'
import type { BodyLog, BodyProfile } from '@/types/progress'

const r1 = (n: number) => Math.round(n * 10) / 10
const r2 = (n: number) => Math.round(n * 100) / 100

function seriesOf(logs: BodyLog[], value: (l: BodyLog) => number | null): Point[] {
  return logs
    .flatMap((l) => {
      const v = value(l)
      return v == null ? [] : [{ date: l.loggedOn, value: v }]
    })
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** Oldest first, entries with a weight. */
export function weightSeries(logs: BodyLog[]): Point[] {
  return seriesOf(logs, (l) => l.weightKg)
}

/** Oldest first. */
export function metricSeries(logs: BodyLog[], profile: BodyProfile, key: MetricKey): Point[] {
  return seriesOf(logs, (l) => metricValue(l, key, profile.heightCm))
}

export interface LinePoint { x: number; y: number }

/** Positions in 0..100 (y 0 is the top). The target always sits at the right edge. */
export function lineLayout(series: Point[], target?: Point | null): { points: LinePoint[]; target: LinePoint | null } {
  if (series.length === 0) return { points: [], target: null }
  const first = series[0].date
  const last = series[series.length - 1].date
  // A target date that has gone by must not push later entries off the chart.
  const end = target && target.date > last ? target.date : last
  const values = series.map((p) => p.value)
  if (target) values.push(target.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const y = (v: number) => r2(scaleY(v, min, max, 0, 100))

  return {
    points: series.map((p) => ({
      x: target && first === end ? 0 : r2(scaleX(p.date, first, end, 0, 100)),
      y: y(p.value),
    })),
    target: target ? { x: 100, y: y(target.value) } : null,
  }
}

function planInput(logs: BodyLog[], profile: BodyProfile): PlanInput | null {
  const weighed = weightSeries(logs)
  const { targetWeightKg, targetDate } = profile
  if (weighed.length === 0 || targetWeightKg == null || targetDate == null) return null
  const first = weighed[0]
  return {
    goal: profile.goal, heightCm: profile.heightCm, startWeightKg: first.value, startDate: first.date,
    currentWeightKg: weighed[weighed.length - 1].value, targetWeightKg, targetDate,
  }
}

export function currentPlan(logs: BodyLog[], profile: BodyProfile, today: string): Plan | null {
  const input = planInput(logs, profile)
  return input ? buildPlan(input, today) : null
}

export type ProgressState = 'no_weight' | 'stay_fit' | 'no_target' | 'active' | 'reached' | 'passed' | 'wrong_direction'

export function progressState(logs: BodyLog[], profile: BodyProfile, today: string): ProgressState {
  if (weightSeries(logs).length === 0) return 'no_weight'
  if (profile.goal === 'stay_fit') return 'stay_fit'
  const plan = currentPlan(logs, profile, today)
  if (!plan) return 'no_target'
  const { verdict } = plan
  return verdict === 'reached' || verdict === 'passed' || verdict === 'wrong_direction' ? verdict : 'active'
}

export function currentStructuredPlan(logs: BodyLog[], profile: BodyProfile, today: string): StructuredPlan | null {
  const input = planInput(logs, profile)
  return input && progressState(logs, profile, today) === 'active' ? buildStructuredPlan(input, today) : null
}

export interface HeroCopy { title: string; text: string }

const LOG_WEIGHT = 'Log your weight'

/** The year is added only when the date could be read as the wrong one. */
function heroDate(date: string, today: string): string {
  const far = Math.abs(dayNumber(date) - dayNumber(today)) > 180
  return far && date.slice(0, 4) !== today.slice(0, 4) ? mediumDate(date) : shortDate(date)
}

const passedText = (targetDate: string, today: string) => `Your target date, ${heroDate(targetDate, today)}, has passed`

export function overviewHero(logs: BodyLog[], profile: BodyProfile, today: string): HeroCopy {
  const state = progressState(logs, profile, today)
  if (state === 'no_weight') return { title: LOG_WEIGHT, text: 'Your progress line starts with it' }

  const weighed = weightSeries(logs)
  const first = weighed[0]
  const current = weighed[weighed.length - 1].value

  if (state === 'reached') return { title: 'Target reached', text: `You are at ${fmtNum(current)} kg` }
  if (state === 'active' || state === 'passed') {
    const plan = currentPlan(logs, profile, today)!
    const title = `${fmtNum(plan.totalChangeKg)} kg to go`
    if (state === 'passed') return { title, text: passedText(profile.targetDate!, today) }
    const days = plan.daysLeft === 1 ? '1 day' : `${plan.daysLeft} days`
    return { title, text: `${days} left, target date ${heroDate(profile.targetDate!, today)}` }
  }

  if (weighed.length === 1) {
    return { title: `${fmtNum(current)} kg`, text: `Your starting weight, ${heroDate(first.date, today)}` }
  }
  const change = r1(current - first.value)
  return {
    title: change === 0 ? 'Same weight' : `${fmtNum(Math.abs(change))} kg ${change < 0 ? 'less' : 'more'}`,
    text: `Since you started on ${heroDate(first.date, today)}`,
  }
}

const PACE_SUFFIX: Partial<Record<Plan['verdict'], string>> = {
  very_slow: ', a gentle pace',
  safe: ', a healthy pace',
  too_fast: ', a very fast pace',
}

export function planHero(logs: BodyLog[], profile: BodyProfile, today: string): HeroCopy {
  switch (progressState(logs, profile, today)) {
    case 'no_weight':
      return { title: LOG_WEIGHT, text: 'Your plan is worked out from it' }
    case 'stay_fit':
      return { title: 'Stay fit', text: 'Keep your body active' }
    case 'no_target':
      return { title: 'Set a target weight', text: 'You get milestones and a weekly plan' }
    case 'reached':
      return { title: 'Target reached', text: 'Set a new goal when you are ready' }
    case 'passed':
      return { title: 'Pick a new date', text: passedText(profile.targetDate!, today) }
    case 'wrong_direction':
      return { title: 'Check your target', text: planMessage(currentPlan(logs, profile, today)!, profile.goal) }
    case 'active': {
      const { verdict } = currentPlan(logs, profile, today)!
      // An active plan has a future target date, so there is always a next milestone.
      const { milestone, diffKg } = currentStructuredPlan(logs, profile, today)!.checkpointsToday!
      return {
        title: `Next stop, ${fmtNum(milestone.expectedWeightKg)} kg`,
        text: `${fmtNum(Math.abs(diffKg))} kg to go by ${heroDate(milestone.date, today)}${PACE_SUFFIX[verdict]}`,
      }
    }
  }
}

/** The ratio moves in hundredths, so one decimal would hide it. */
export function fmtMetric(key: MetricKey, n: number): string {
  return key === 'whr' ? n.toFixed(2) : fmtNum(n)
}

export function fmtChange(key: MetricKey, n: number): string {
  const size = fmtMetric(key, Math.abs(n))
  if (size === fmtMetric(key, 0)) return 'Same'
  return `${n > 0 ? '+' : '\u2212'}${size}`
}

export function metricSummary(row: ReportRow, startDate: string): string {
  const since = shortDate(startDate)
  let text: string
  if (row.change == null) text = `First measured on ${since}`
  else {
    const size = fmtMetric(row.key, Math.abs(row.change))
    const unit = row.unit ? ` ${row.unit}` : ''
    text = size === fmtMetric(row.key, 0)
      ? `No change since ${since}`
      : `${size}${unit} ${row.change < 0 ? 'less' : 'more'} than on ${since}`
  }
  if (row.key !== 'bmi' || row.latest == null) return text
  return `${bmiCategory(row.latest)}, ${text.charAt(0).toLowerCase()}${text.slice(1)}`
}

export type LogValues = Partial<Record<'weight_kg' | 'waist_cm' | 'hips_cm' | 'chest_cm' | 'arm_cm' | 'thigh_cm', number>>

/** The request body for save_body_log. */
export function logBody(logs: BodyLog[], date: string, values: LogValues): LogValues & { logged_on: string } {
  // A second save on the same day replaces the whole row, so what that day already holds has to be sent again.
  const saved = logs.find((l) => l.loggedOn === date)
  const stored = {
    weight_kg: saved?.weightKg, waist_cm: saved?.waistCm, hips_cm: saved?.hipsCm,
    chest_cm: saved?.chestCm, arm_cm: saved?.armCm, thigh_cm: saved?.thighCm,
  }
  const merged = Object.entries({ ...stored, ...values }).filter(([, v]) => v != null)
  return { ...(Object.fromEntries(merged) as LogValues), logged_on: date }
}
