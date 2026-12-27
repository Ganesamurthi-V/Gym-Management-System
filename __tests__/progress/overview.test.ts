import { describe, expect, it } from 'vitest'
import {
  currentPlan, currentStructuredPlan, fmtChange, fmtMetric, lineLayout, logBody, metricSeries, metricSummary,
  overviewHero, planHero, progressState, weightSeries,
} from '@/lib/progress/overview'
import { planMessage } from '@/lib/progress/plan'
import { buildReport, type MetricKey } from '@/lib/progress/report'
import type { BodyLog, BodyProfile } from '@/types/progress'

const TODAY = '2026-12-27'

const log = (loggedOn: string, o: Partial<BodyLog> = {}): BodyLog => ({
  id: loggedOn, loggedOn, weightKg: null, waistCm: null, chestCm: null, hipsCm: null, armCm: null, thighCm: null, ...o,
})
const profile = (o: Partial<BodyProfile> = {}): BodyProfile => ({
  heightCm: 170, goal: 'lose_fat', targetWeightKg: 71, targetDate: '2027-02-10', ...o,
})
// Newest first, as the API returns them.
const logs = [log('2026-12-20', { weightKg: 76 }), log('2026-10-18', { weightKg: 78.2 })]
const one = [log('2026-10-18', { weightKg: 76.2 })]

const heroes = (l: BodyLog[], p: BodyProfile) => [
  progressState(l, p, TODAY), overviewHero(l, p, TODAY), planHero(l, p, TODAY),
] as const

describe('series and plan', () => {
  it('sorts oldest first and skips entries without the value', () => {
    const mixed = [log('2026-12-22', { waistCm: 80 }), ...logs].reverse()
    expect(weightSeries(mixed)).toEqual([{ date: '2026-10-18', value: 78.2 }, { date: '2026-12-20', value: 76 }])
    expect(metricSeries(mixed, profile(), 'waist')).toEqual([{ date: '2026-12-22', value: 80 }])
    expect(metricSeries(logs, profile(), 'bmi').map((p) => p.value)).toEqual([27.1, 26.3])
  })
  it('starts at the oldest weight whatever the order', () => {
    const a = currentPlan(logs, profile(), TODAY)!
    expect(a).toEqual(currentPlan([...logs].reverse(), profile(), TODAY))
    expect(a.totalChangeKg).toBe(5)
  })
  it('has no plan without a weight, a target or a goal that moves weight', () => {
    expect(currentPlan([], profile(), TODAY)).toBeNull()
    expect(currentPlan(logs, profile({ targetWeightKg: null, targetDate: null }), TODAY)).toBeNull()
    expect(currentPlan(logs, profile({ goal: 'stay_fit' }), TODAY)).toBeNull()
    expect(currentStructuredPlan(logs, profile({ targetDate: '2026-12-01' }), TODAY)).toBeNull()
    expect(currentStructuredPlan(logs, profile(), TODAY)!.milestones.at(-1)!.expectedWeightKg).toBe(71)
  })
})

describe('hero copy', () => {
  it('no_weight', () => {
    expect(heroes([log('2026-12-20', { waistCm: 80 })], profile())).toEqual([
      'no_weight',
      { title: 'Log your weight', text: 'Your progress line starts with it' },
      { title: 'Log your weight', text: 'Your plan is worked out from it' },
    ])
  })
  it('active', () => {
    const [state, overview, plan] = heroes(logs, profile())
    expect(state).toBe('active')
    expect(overview).toEqual({ title: '5 kg to go', text: '45 days left, target date 10 Feb' })
    // 45 days: milestones every 14 days, the first one on 10 Jan at 76 - 5 * 14/45.
    expect(plan).toEqual({ title: 'Next stop, 74.4 kg', text: '1.6 kg to go by 10 Jan, a healthy pace' })
  })
  it('active pace suffix follows the verdict', () => {
    expect(planHero(logs, profile({ targetWeightKg: 65 }), TODAY).text).toContain(', a very fast pace')
    expect(planHero(logs, profile({ targetWeightKg: 75 }), TODAY).text).toContain(', a gentle pace')
  })
  it('singular day', () => {
    expect(overviewHero(logs, profile({ targetDate: '2026-12-28' }), TODAY).text).toBe('1 day left, target date 28 Dec')
  })
  it('adds the year only to a far date in another year', () => {
    expect(overviewHero(logs, profile({ targetDate: '2027-08-01' }), TODAY).text).toContain('target date 1 Aug 2027')
  })
  it('reached', () => {
    expect(heroes(logs, profile({ targetWeightKg: 76 }))).toEqual([
      'reached',
      { title: 'Target reached', text: 'You are at 76 kg' },
      { title: 'Target reached', text: 'Set a new goal when you are ready' },
    ])
  })
  it('passed', () => {
    expect(heroes(logs, profile({ targetDate: '2026-12-10' }))).toEqual([
      'passed',
      { title: '5 kg to go', text: 'Your target date, 10 Dec, has passed' },
      { title: 'Pick a new date', text: 'Your target date, 10 Dec, has passed' },
    ])
  })
  it('wrong_direction', () => {
    const p = profile({ targetWeightKg: 90 })
    const [state, overview, plan] = heroes(logs, p)
    expect(state).toBe('wrong_direction')
    expect(overview).toEqual({ title: '2.2 kg less', text: 'Since you started on 18 Oct' })
    expect(plan).toEqual({ title: 'Check your target', text: planMessage(currentPlan(logs, p, TODAY)!, p.goal) })
  })
  it('no_target', () => {
    expect(heroes(one, profile({ targetWeightKg: null, targetDate: null }))).toEqual([
      'no_target',
      { title: '76.2 kg', text: 'Your starting weight, 18 Oct' },
      { title: 'Set a target weight', text: 'You get milestones and a weekly plan' },
    ])
  })
  it('stay_fit, with more, less or the same weight', () => {
    const p = profile({ goal: 'stay_fit', targetWeightKg: null, targetDate: null })
    expect(heroes(logs, p)).toEqual([
      'stay_fit',
      { title: '2.2 kg less', text: 'Since you started on 18 Oct' },
      { title: 'Stay fit', text: 'Keep your body active' },
    ])
    const to = (w: number) => overviewHero([log('2026-12-20', { weightKg: w }), ...one], p, TODAY).title
    expect(to(78.4)).toBe('2.2 kg more')
    expect(to(76.2)).toBe('Same weight')
  })
})

describe('lineLayout', () => {
  const pts = (...v: [string, number][]) => v.map(([date, value]) => ({ date, value }))
  const finite = (r: ReturnType<typeof lineLayout>) =>
    [...r.points, ...(r.target ? [r.target] : [])].every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))

  it('losing: goes down to the target', () => {
    const r = lineLayout(pts(['2026-10-01', 80], ['2026-10-11', 75]), { date: '2026-10-21', value: 70 })
    expect(r.points).toEqual([{ x: 0, y: 0 }, { x: 50, y: 50 }])
    expect(r.target).toEqual({ x: 100, y: 100 })
  })
  it('gaining: goes up to the target', () => {
    const r = lineLayout(pts(['2026-10-01', 60], ['2026-10-11', 65]), { date: '2026-10-21', value: 70 })
    expect(r.points).toEqual([{ x: 0, y: 100 }, { x: 50, y: 50 }])
    expect(r.target).toEqual({ x: 100, y: 0 })
  })
  it('flat data sits in the middle', () => {
    expect(lineLayout(pts(['2026-10-01', 70], ['2026-10-04', 70])).points).toEqual([{ x: 0, y: 50 }, { x: 100, y: 50 }])
  })
  it('rounds to 2 decimals', () => {
    expect(lineLayout(pts(['2026-10-01', 0], ['2026-10-02', 1], ['2026-10-04', 3])).points[1]).toEqual({ x: 33.33, y: 66.67 })
  })
  it('single point, with and without a target', () => {
    expect(lineLayout(pts(['2026-10-01', 70]))).toEqual({ points: [{ x: 50, y: 50 }], target: null })
    expect(lineLayout(pts(['2026-10-01', 70]), { date: '2026-11-01', value: 65 })).toEqual({
      points: [{ x: 0, y: 0 }], target: { x: 100, y: 100 },
    })
  })
  it('empty', () => {
    expect(lineLayout([], { date: '2026-11-01', value: 65 })).toEqual({ points: [], target: null })
  })
  it('a target date on or before the last entry stays at the right edge with no NaN', () => {
    for (const date of ['2026-10-01', '2026-09-01']) {
      const r = lineLayout(pts(['2026-10-01', 70]), { date, value: 70 })
      expect(finite(r)).toBe(true)
      expect(r.target!.x).toBe(100)
    }
    const late = lineLayout(pts(['2026-10-01', 80], ['2026-10-11', 75]), { date: '2026-10-05', value: 70 })
    expect(finite(late)).toBe(true)
    expect(late.points.map((p) => p.x)).toEqual([0, 100])
    expect(late.target!.x).toBe(100)
  })
})

describe('metric text', () => {
  const report = buildReport(
    [
      log('2026-10-18', { weightKg: 70, waistCm: 86, hipsCm: 100, armCm: 30 }),
      log('2026-12-20', { weightKg: 68, waistCm: 83, hipsCm: 100, chestCm: 95 }),
      log('2026-12-21', { armCm: 30 }),
    ],
    profile(),
  )
  const summary = (key: MetricKey) => metricSummary(report.rows.find((r) => r.key === key)!, '2026-10-18')

  it('formats values and changes', () => {
    expect(fmtMetric('whr', 0.9)).toBe('0.90')
    expect(fmtMetric('waist', 80)).toBe('80')
    expect(fmtChange('weight', 1)).toBe('+1')
    expect(fmtChange('weight', -2.2)).toBe('\u22122.2')
    expect(fmtChange('weight', 0)).toBe('Same')
    expect(fmtChange('weight', -0.04)).toBe('Same')
    expect(fmtChange('whr', -0.02)).toBe('\u22120.02')
    expect(fmtChange('whr', 0)).toBe('Same')
  })
  it('summarises a row', () => {
    expect(summary('waist')).toBe('3 cm less than on 18 Oct')
    expect(summary('weight')).toBe('2 kg less than on 18 Oct')
    expect(summary('chest')).toBe('First measured on 18 Oct')
    expect(summary('arm')).toBe('No change since 18 Oct')
    expect(summary('whr')).toBe('0.03 less than on 18 Oct')
    expect(summary('bmi')).toBe('Overweight, 0.7 less than on 18 Oct')
  })
})

describe('logBody', () => {
  const saved = [log('2026-12-27', { weightKg: 75, hipsCm: 100 }), log('2026-12-20', { waistCm: 90, armCm: 30 })]

  it('keeps the same day weight when adding a waist, and drops nulls', () => {
    expect(logBody(saved, '2026-12-27', { waist_cm: 82 })).toStrictEqual({
      weight_kg: 75, hips_cm: 100, waist_cm: 82, logged_on: '2026-12-27',
    })
  })
  it('a new value wins over the saved one', () => {
    expect(logBody(saved, '2026-12-27', { weight_kg: 74 }).weight_kg).toBe(74)
  })
  it('ignores other days', () => {
    expect(logBody(saved, '2026-12-26', { weight_kg: 74 })).toStrictEqual({ weight_kg: 74, logged_on: '2026-12-26' })
  })
})
