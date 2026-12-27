import { HeroText, HeroTitle, MemberHero } from '@/components/member/MemberHero'
import { shortDate, type Point } from '@/lib/progress/chart'
import { fmtMetric, lineLayout } from '@/lib/progress/overview'
import type { MetricKey } from '@/lib/progress/report'
import { cn } from '@/lib/utils'

/** The header panel of one tab: its h1 and line of text, with the chart below (beside them from md). */
export function TabHero({ title, text, children }: Readonly<{ title: React.ReactNode; text: string; children?: React.ReactNode }>) {
  return (
    <MemberHero overlap className="[@media(min-width:768px)_and_(max-height:500px)]:pb-[52px]">
      <div className="pt-[18px] md:grid md:grid-cols-2 md:items-center md:gap-x-7 [@media(min-width:768px)_and_(max-height:500px)]:pt-0">
        <div className="min-w-0">
          <HeroTitle className="break-words text-[30px] leading-9">{title}</HeroTitle>
          <HeroText className="mt-0.5">{text}</HeroText>
        </div>
        {children && <div className="mt-3 min-w-0 md:mt-0">{children}</div>}
      </div>
    </MemberHero>
  )
}

/** A dot or label placed by the 0..100 positions of the line. HTML, so text is never stretched with the SVG. */
const DOT = 'absolute -translate-x-1/2 -translate-y-1/2 rounded-full'
const LABEL = 'absolute whitespace-nowrap leading-[22px]'

/** Dots and labels appear as the line, drawn left to right by `animate-draw-right`, reaches them. */
const arrive = (x: number) => ({ animationDelay: `${Math.round(100 + x * 6)}ms` })

const above = (y: number, gap: number) => ({ bottom: `calc(${100 - y}% + ${gap}px)` })
const below = (y: number, gap: number) => ({ top: `calc(${y}% + ${gap}px)` })

export function HeroLine({ series, target = null, name, unit, metric, variant }: Readonly<{
  series: Point[]
  target?: Point | null
  name: string
  unit: string
  metric: MetricKey
  variant: 'overview' | 'body'
}>) {
  const layout = lineLayout(series, target)
  const first = series[0]
  const last = series[series.length - 1]
  const start = layout.points[0]
  const now = layout.points[layout.points.length - 1]
  const goal = layout.target
  const single = series.length === 1
  const overview = variant === 'overview'

  const value = (n: number) => fmtMetric(metric, n)
  const withUnit = (n: number) => (unit ? `${value(n)} ${unit}` : value(n))
  const label =
    (single
      ? `${name} ${withUnit(last.value)} on ${shortDate(last.date)}`
      : `${name} went from ${withUnit(first.value)} on ${shortDate(first.date)} to ${withUnit(last.value)} on ${shortDate(last.date)}`) +
    (target ? `. The target is ${withUnit(target.value)} on ${shortDate(target.date)}` : '')

  // Start hides when "now" is too close to it, the "now" date when too close to the target's.
  const showStart = !single && now.x >= 24
  const showNowDate = !goal || goal.x - now.x >= 24

  // The now value goes on whichever side of its dot the line leaves free.
  const nowRight = goal != null && now.x <= 60
  const previous = series[series.length - 2] ?? last
  let nowStyle: React.CSSProperties
  if (single && !goal) {
    nowStyle = { left: `calc(${now.x}% + 16px)`, top: `calc(${now.y}% - 11px)` }
  } else if (nowRight) {
    nowStyle = { left: `calc(${now.x}% + 4px)`, ...(target!.value <= last.value ? above(now.y, 10) : below(now.y, 10)) }
  } else {
    nowStyle = { right: `calc(${100 - now.x}% + 14px)`, ...(previous.value > last.value ? below(now.y, -6) : above(now.y, -6)) }
  }

  // Near the right edge the target value swaps sides, so it cannot sit on the now value.
  const targetAbove = target != null && (target.value < last.value) !== now.x > 80

  return (
    <div
      role="img" aria-label={label}
      className={
        overview
          ? '[--plot:104px] [@media(max-height:700px)]:[--plot:88px] [@media(min-width:768px)_and_(max-height:500px)]:[--plot:72px]'
          : '[--plot:72px] [@media(min-width:768px)_and_(max-height:500px)]:[--plot:56px]'
      }
    >
      <div aria-hidden="true" className={cn('relative', overview ? 'h-[calc(var(--plot)+58px)]' : 'h-[calc(var(--plot)+24px)]')}>
        <div className={cn('absolute left-2.5 right-4', overview ? 'bottom-7 top-[30px]' : 'inset-y-3')}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="animate-draw-right absolute inset-0 h-full w-full overflow-visible">
            {goal && (
              <line
                x1={now.x} y1={now.y} x2={goal.x} y2={goal.y} vectorEffect="non-scaling-stroke"
                className="stroke-hero-bar" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 9"
              />
            )}
            {!single && (
              <polyline
                points={layout.points.map((p) => `${p.x},${p.y}`).join(' ')} vectorEffect="non-scaling-stroke"
                fill="none" className="stroke-white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"
              />
            )}
          </svg>
          {!single && <span className={cn(DOT, 'animate-soft-fade h-2.5 w-2.5 bg-white')} style={{ left: `${start.x}%`, top: `${start.y}%` }} />}
          {goal && <span className={cn(DOT, 'animate-soft-fade h-4 w-4 border-[3px] border-hero-muted')} style={{ left: `${goal.x}%`, top: `${goal.y}%`, ...arrive(goal.x) }} />}
          <span className={cn(DOT, 'animate-soft-fade h-3.5 w-3.5 bg-white ring-4 ring-hero')} style={{ left: `${now.x}%`, top: `${now.y}%`, ...arrive(now.x) }} />

          {overview && (
            <>
              {showStart && (
                <span
                  className={cn(LABEL, '-left-1.5 text-[15px] font-semibold text-hero-muted')}
                  style={last.value <= first.value ? above(start.y, 8) : below(start.y, 8)}
                >
                  {value(first.value)}
                </span>
              )}
              <span className={cn(LABEL, 'animate-soft-fade text-[19px] font-bold text-white')} style={{ ...nowStyle, ...arrive(now.x) }}>{withUnit(last.value)}</span>
              {goal && (
                <span
                  className={cn(LABEL, 'animate-soft-fade -right-2.5 text-[15px] font-semibold text-hero-silver')}
                  style={{ ...(targetAbove ? above(goal.y, 10) : below(goal.y, 10)), ...arrive(goal.x) }}
                >
                  {withUnit(target!.value)}
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {overview ? (
        <div aria-hidden="true" className="relative ml-2.5 mr-4 h-[18px] text-sm font-medium leading-[18px] text-hero-muted">
          {showStart && <span className="absolute -left-1.5">{shortDate(first.date)}</span>}
          {showNowDate && (
            <span
              className={cn('absolute whitespace-nowrap text-white', now.x > 80 ? '-right-1.5' : now.x < 12 ? '-left-1.5' : '-translate-x-1/2')}
              style={now.x > 80 || now.x < 12 ? undefined : { left: `${now.x}%` }}
            >
              {shortDate(last.date)}
            </span>
          )}
          {goal && <span className="absolute -right-2.5">{shortDate(target!.date)}</span>}
        </div>
      ) : (
        <div aria-hidden="true" className={cn('mt-1 flex gap-3 text-sm font-medium leading-[18px] text-hero-muted', single ? 'justify-center' : 'justify-between')}>
          {!single && <span>{withUnit(first.value)}, {shortDate(first.date)}</span>}
          <span className="text-white">{shortDate(last.date)}</span>
        </div>
      )}
    </div>
  )
}
