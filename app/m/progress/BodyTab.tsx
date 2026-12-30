import { useState } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { MemberBody } from '@/components/member/MemberHero'
import { shortDate } from '@/lib/progress/chart'
import { fmtMetric, metricSeries, metricSummary } from '@/lib/progress/overview'
import { NOT_MEDICAL_TEXT } from '@/lib/progress/plan'
import { buildReport, measurementsDue, type MetricKey } from '@/lib/progress/report'
import { cn } from '@/lib/utils'
import type { BodyLog, BodyProfile } from '@/types/progress'
import { BigValue, HeroLine, TabHero } from './HeroLine'
import { LOGGABLE, type Loggable } from './LogWeightSheet'

const ORDER: MetricKey[] = ['weight', 'waist', 'hips', 'chest', 'arm', 'thigh', 'bmi', 'whr']

export function BodyTab({ logs, profile, today, metric, onMetric, onMeasure, onLog }: Readonly<{
  logs: BodyLog[]
  profile: BodyProfile
  today: string
  metric: MetricKey | null
  onMetric: (key: MetricKey) => void
  onMeasure: () => void
  onLog: (measure: Loggable) => void
}>) {
  const [picked, setPicked] = useState<string | null>(null)
  const report = buildReport(logs, profile).rows
  const rows = ORDER.flatMap((key) => {
    const r = report.find((x) => x.key === key)
    if (!r || r.latest == null) return []
    return [key === 'whr' ? { ...r, label: 'Waist-hip' } : r]
  })
  // Falls back when the chosen measure has no value left, e.g. after its only entry is deleted.
  const row = rows.find((r) => r.key === metric) ?? rows.find((r) => r.key === 'waist') ?? rows[0]
  const series = metricSeries(logs, profile, row.key)

  const found = series.findIndex((p) => p.date === picked)
  const at = found < 0 ? series.length - 1 : found
  const shown = series[at]
  // BMI comes from the weight. Waist-hip needs two readings, so it opens the full tape sheet.
  const measure: Loggable | null = row.key === 'bmi' ? 'weight' : row.key === 'whr' ? null : row.key

  return (
    <>
      <TabHero
        head={
          <>
            <BigValue
              name={row.label} unit={row.unit} value={fmtMetric(row.key, shown.value)}
              label={at === series.length - 1 ? row.label : `${row.label}, ${shortDate(shown.date)}`}
            />
            <p className="mt-0.5 text-base font-bold leading-[22px]">{metricSummary(row, series[0].date)}</p>
          </>
        }
      >
        {/* Keyed so each measure draws its own line. */}
        <HeroLine key={row.key} variant="body" metric={row.key} name={row.label} unit={row.unit} series={series} selected={at} onSelect={setPicked} />
      </TabHero>
      <MemberBody>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          {rows.map((r) => {
            const size = r.change == null ? null : fmtMetric(r.key, Math.abs(r.change))
            return (
              <button
                key={r.key} type="button" aria-pressed={r.key === row.key}
                onClick={() => { setPicked(null); onMetric(r.key) }}
                className={cn(
                  'min-w-0 rounded-[14px] border-2 px-2.5 py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis xs:px-3',
                  r.key === row.key ? 'border-emphasis bg-surface-card' : 'border-transparent bg-slate-100',
                )}
              >
                <span className="flex flex-wrap justify-between gap-x-1 text-[15px] leading-[22px] text-slate-500">
                  <span>{r.label}</span>
                  {size != null && (
                    <span className="whitespace-nowrap text-sm leading-[22px]">
                      {size === fmtMetric(r.key, 0) ? 'Same' : `${size} ${(r.change as number) < 0 ? 'less' : 'more'}`}
                    </span>
                  )}
                </span>
                <span className="block whitespace-nowrap text-2xl font-bold leading-[30px] text-slate-900">
                  {fmtMetric(r.key, r.latest as number)}
                  {r.unit && <span className="ml-1.5 text-[15px] font-medium">{r.unit}</span>}
                </span>
              </button>
            )
          })}
        </div>
        {measurementsDue(logs, today) && (
          <p className="text-center text-[15px] font-semibold text-slate-900">Time for your monthly check-in</p>
        )}
        <div>
          <button type="button" onClick={() => (measure ? onLog(measure) : onMeasure())} className="pill-btn">
            {measure ? `Log ${LOGGABLE[measure]}` : 'Add measurements'}
          </button>
          {measure && (
            <button
              type="button" onClick={onMeasure}
              className="mt-1 min-h-[48px] w-full text-base font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis"
            >
              Add all measurements
            </button>
          )}
        </div>
        <p className="text-center text-[15px] leading-5 text-slate-500">Tap a number to see its chart.</p>
        <Link
          href="/m/progress/entries"
          className="flex min-h-[60px] items-center justify-between gap-2 border-y border-surface-border text-base font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emphasis"
        >
          <span>{logs.length === 1 ? 'All entries' : `All ${logs.length} entries`}</span>
          <ChevronRight aria-hidden="true" className="h-[17px] w-[17px] shrink-0" />
        </Link>
        <p className="text-center text-sm leading-[18px] text-slate-500">{NOT_MEDICAL_TEXT}</p>
      </MemberBody>
    </>
  )
}
