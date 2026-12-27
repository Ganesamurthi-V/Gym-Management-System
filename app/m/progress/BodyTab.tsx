import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { MemberBody } from '@/components/member/MemberHero'
import { fmtChange, fmtMetric, metricSeries, metricSummary } from '@/lib/progress/overview'
import { NOT_MEDICAL_TEXT } from '@/lib/progress/plan'
import { buildReport, measurementsDue, type MetricKey } from '@/lib/progress/report'
import { cn } from '@/lib/utils'
import type { BodyLog, BodyProfile } from '@/types/progress'
import { TONE_CLASS } from './fields'
import { HeroLine, TabHero } from './HeroLine'

const ORDER: MetricKey[] = ['weight', 'waist', 'hips', 'chest', 'arm', 'thigh', 'bmi', 'whr']

export function BodyTab({ logs, profile, today, metric, onMetric, onMeasure }: Readonly<{
  logs: BodyLog[]
  profile: BodyProfile
  today: string
  metric: MetricKey | null
  onMetric: (key: MetricKey) => void
  onMeasure: () => void
}>) {
  const report = buildReport(logs, profile).rows
  const rows = ORDER.flatMap((key) => {
    const r = report.find((x) => x.key === key)
    if (!r || r.latest == null) return []
    return [key === 'whr' ? { ...r, label: 'Waist-hip' } : r]
  })
  // Falls back when the chosen measure has no value left, e.g. after its only entry is deleted.
  const row = rows.find((r) => r.key === metric) ?? rows.find((r) => r.key === 'waist') ?? rows[0]
  const series = metricSeries(logs, profile, row.key)

  return (
    <>
      <TabHero
        title={
          <>
            {row.label} {fmtMetric(row.key, row.latest as number)}
            {row.unit && <span className="ml-2 text-[19px] font-medium leading-none tracking-normal text-hero-muted">{row.unit}</span>}
          </>
        }
        text={metricSummary(row, series[0].date)}
      >
        {/* Keyed so each measure draws its own line. */}
        <HeroLine key={row.key} variant="body" metric={row.key} name={row.label} unit={row.unit} series={series} />
      </TabHero>
      <MemberBody overlap className="md:grid md:grid-cols-2 md:items-start">
        <section className="tile-float grid grid-cols-2 gap-2 p-2.5">
          {rows.map((r) => (
            <button
              key={r.key} type="button" aria-pressed={r.key === row.key} onClick={() => onMetric(r.key)}
              className={cn(
                'flex min-h-[64px] min-w-0 flex-col justify-center rounded-2xl px-2.5 py-1.5 text-left ring-inset focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis xs:px-3.5',
                r.key === row.key ? 'bg-slate-100 ring-2 ring-emphasis' : 'ring-1 ring-surface-border',
              )}
            >
              <span className="text-[15px] leading-[19px] text-slate-500">{r.label}</span>
              <span className="flex flex-wrap items-baseline justify-between gap-x-1.5">
                <span className="whitespace-nowrap text-xl font-semibold leading-[26px] text-slate-900">
                  {fmtMetric(r.key, r.latest as number)}
                  {r.unit && <span className="ml-1 text-sm font-medium text-slate-500">{r.unit}</span>}
                </span>
                {r.change != null && (
                  <span className={cn('whitespace-nowrap text-[15px] font-bold', TONE_CLASS[r.tone])}>{fmtChange(r.key, r.change)}</span>
                )}
              </span>
            </button>
          ))}
          <Link
            href="/m/progress/entries"
            className={cn(
              'flex min-w-0 items-center justify-between gap-2 rounded-2xl px-2.5 text-base font-semibold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis xs:px-3.5',
              // Alone on its line when the measures fill theirs.
              rows.length % 2 === 0 ? 'col-span-2 min-h-[48px]' : 'min-h-[64px]',
            )}
          >
            <span>{logs.length === 1 ? 'All entries' : `All ${logs.length} entries`}</span>
            <ChevronRight aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-slate-500" />
          </Link>
        </section>
        {/* Beside the card (from md) it starts below the dark panel: a dark button would vanish into it. */}
        <div className="flex min-w-0 flex-col gap-2.5 md:mt-[60px]">
          {measurementsDue(logs, today) && (
            <p className="text-center text-[15px] font-semibold text-slate-900">Time for your monthly check-in</p>
          )}
          <button type="button" onClick={onMeasure} className="pill-btn">Add measurements</button>
          <p className="text-center text-sm leading-[18px] text-slate-500">{NOT_MEDICAL_TEXT}</p>
        </div>
      </MemberBody>
    </>
  )
}
