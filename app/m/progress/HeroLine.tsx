import { HeroTitle, MemberHero } from '@/components/member/MemberHero'
import { shortDate, type Point } from '@/lib/progress/chart'
import { fmtMetric, lineLayout } from '@/lib/progress/overview'
import type { MetricKey } from '@/lib/progress/report'
import { cn } from '@/lib/utils'

/** The header panel of one tab: its heading, with the chart below (beside it from md). */
export function TabHero({ head, children }: Readonly<{ head: React.ReactNode; children?: React.ReactNode }>) {
  return (
    <MemberHero className="[@media(min-width:768px)_and_(max-height:500px)]:pb-[52px]">
      <div className="pt-4 md:grid md:grid-cols-2 md:items-center md:gap-x-7 [@media(min-width:768px)_and_(max-height:500px)]:pt-0">
        <div className="min-w-0">{head}</div>
        {children && <div className="mt-2 min-w-0 md:mt-0">{children}</div>}
      </div>
    </MemberHero>
  )
}

/** The big number of a tab with what it is above it. It is the tab's h1, so `name` is repeated in it for screen readers. */
export function BigValue({ label, name, value, unit }: Readonly<{ label: string; name: string; value: string; unit: string }>) {
  return (
    <div className="min-w-0" aria-live="polite">
      <p aria-hidden="true" className="text-base leading-[22px] text-hero-muted">{label}</p>
      <HeroTitle className="whitespace-nowrap text-[40px] leading-[50px] tracking-[-0.025em] xs:text-[48px]">
        <span className="sr-only">{name} </span>
        {value}
        {unit && <span className="ml-2 text-xl tracking-normal">{unit}</span>}
      </HeroTitle>
    </div>
  )
}

/** A dot placed by the 0..100 positions of the line. HTML, so it is never stretched with the SVG. */
const DOT = 'absolute -translate-x-1/2 -translate-y-1/2 rounded-full'

/** Dots appear as the line, drawn left to right by `animate-draw-right`, reaches them. */
const arrive = (x: number) => ({ animationDelay: `${Math.round(100 + x * 6)}ms` })

export function HeroLine({ series, target = null, name, unit, metric, variant, selected, onSelect }: Readonly<{
  series: Point[]
  target?: Point | null
  name: string
  unit: string
  metric: MetricKey
  variant: 'overview' | 'body'
  /** Index in `series` of the day shown in the big number. */
  selected: number
  onSelect: (date: string) => void
}>) {
  const layout = lineLayout(series, target)
  const first = series[0]
  const last = series[series.length - 1]
  const at = layout.points[selected]
  const goal = layout.target
  const now = layout.points[layout.points.length - 1]
  const single = series.length === 1

  const withUnit = (n: number) => (unit ? `${fmtMetric(metric, n)} ${unit}` : fmtMetric(metric, n))
  const label =
    (single
      ? `${name} ${withUnit(last.value)} on ${shortDate(last.date)}`
      : `${name} went from ${withUnit(first.value)} on ${shortDate(first.date)} to ${withUnit(last.value)} on ${shortDate(last.date)}`) +
    (target ? `. The target is ${withUnit(target.value)} on ${shortDate(target.date)}` : '')

  /** Halfway between two points, so the point closest to a tap is the one picked. */
  const mid = (i: number, j: number) => (layout.points[i].x + layout.points[j].x) / 2

  return (
    <div
      className={cn(
        'relative',
        variant === 'overview'
          ? 'h-32 [@media(max-height:700px)]:h-[104px] [@media(min-width:768px)_and_(max-height:500px)]:h-[96px]'
          : 'h-[74px] [@media(min-width:768px)_and_(max-height:500px)]:h-[64px]',
      )}
    >
      <div role="img" aria-label={label} className="absolute inset-x-2.5 inset-y-2.5">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="animate-draw-right absolute inset-0 h-full w-full overflow-visible">
          {goal && (
            <line
              x1={now.x} y1={now.y} x2={goal.x} y2={goal.y} vectorEffect="non-scaling-stroke"
              className="stroke-hero-bar" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 8"
            />
          )}
          {!single && (
            <polyline
              points={layout.points.map((p) => `${p.x},${p.y}`).join(' ')} vectorEffect="non-scaling-stroke"
              fill="none" className="stroke-white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"
            />
          )}
        </svg>
        {goal && <span className={cn(DOT, 'animate-soft-fade h-[15px] w-[15px] border-[3px] border-hero-silver bg-hero')} style={{ left: `${goal.x}%`, top: `${goal.y}%`, ...arrive(goal.x) }} />}
        <span className={cn(DOT, 'animate-soft-fade h-5 w-5 border-4 border-hero-line bg-white')} style={{ left: `${at.x}%`, top: `${at.y}%`, ...arrive(at.x) }} />
      </div>

      {/* One button per entry, the full height of the chart; the first and last run to its edges. */}
      <div className="absolute inset-x-2.5 inset-y-0">
        {series.map((p, i) => (
          <button
            key={p.date} type="button" onClick={() => onSelect(p.date)}
            aria-label={`${shortDate(p.date)}, ${withUnit(p.value)}`} aria-pressed={i === selected}
            className="absolute inset-y-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
            style={{
              left: i === 0 ? -10 : `${mid(i - 1, i)}%`,
              right: i === series.length - 1 ? -10 : `${100 - mid(i, i + 1)}%`,
            }}
          />
        ))}
      </div>
    </div>
  )
}
