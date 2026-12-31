import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The member app's ring: a tick-mark dial around a thick arc. Always drawn on the dark header
 * panel, so its colours are the literal `hero` ones in both themes.
 *
 * `segments` splits the arc into countable parts (days this week, sets); without it the arc is
 * continuous. No hooks, so it renders in Server Components; the ring opens clockwise on mount (CSS) and the arc eases through a CSS transition
 * when a client parent changes `value` (the rest countdown).
 *
 * A big ring shrinks on a short screen (small phone, phone held sideways) so the cards under it are still in
 * view. The box is a size container: text inside set in `cqw` shrinks with it.
 */
const TICKS = 60

export function DialRing({
  value,
  size = 232,
  label,
  segments,
  className,
  children,
}: Readonly<{
  /** 0 to 1. Ignored for the arc when `segments` is set. */
  value: number
  size?: number
  /** Accessible text for the whole ring, e.g. "3 of 5 days done". */
  label: string
  segments?: { done: number; total: number }
  className?: string
  children?: ReactNode
}>) {
  const big = size > 180
  const c = size / 2
  const width = big ? 12 : 10
  const tickWidth = big ? 5 : 4
  const tickRadius = c - tickWidth / 2 - 1
  const radius = c - (big ? 24 : 17)
  const circumference = 2 * Math.PI * radius
  const step = (2 * Math.PI * tickRadius) / TICKS

  const total = segments ? Math.max(1, segments.total) : 1
  const raw = segments ? segments.done / total : value
  const fraction = Math.min(1, Math.max(0, Number.isFinite(raw) ? raw : 0))
  const lit = Math.round(TICKS * fraction)
  // Dash list that draws the first `lit` ticks, then one gap longer than the circle.
  const litDashes = `${Array.from({ length: lit }, () => `1.5 ${(step - 1.5).toFixed(3)}`).join(' ')} 0 ${Math.ceil(2 * Math.PI * c)}`

  const gap = width + 10
  const part = circumference / total
  const segmentStart = -90 + (gap / 2 / radius) * (180 / Math.PI)

  return (
    <div className={cn('relative shrink-0', className)} style={{ width: big ? `clamp(156px, 31dvh, ${size}px)` : size, aspectRatio: 1, containerType: 'inline-size' }}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} fill="none" className={cn('animate-dial-sweep block h-full w-full', segments && total > 1 ? '[--dial-from:-2deg]' : '[--dial-from:-5.5deg]')}>
        <circle cx={c} cy={c} r={tickRadius} className="stroke-hero-tick" strokeWidth={tickWidth} strokeDasharray={`1.5 ${(step - 1.5).toFixed(3)}`} transform={`rotate(-90 ${c} ${c})`} />
        {lit > 0 && (
          <circle cx={c} cy={c} r={tickRadius} stroke="#fff" strokeWidth={tickWidth} strokeDasharray={litDashes} transform={`rotate(-90 ${c} ${c})`} />
        )}
        {segments && total > 1 ? (
          Array.from({ length: total }, (_, i) => (
            <circle
              key={i}
              cx={c}
              cy={c}
              r={radius}
              className={cn('transition-[stroke] duration-500', i < segments.done ? 'stroke-hero-silver' : 'stroke-hero-track')}
              strokeWidth={width}
              strokeLinecap="round"
              // Many short segments (a 10-set exercise) must not go negative.
              strokeDasharray={`${Math.max(1, part - gap).toFixed(2)} ${circumference.toFixed(2)}`}
              transform={`rotate(${(segmentStart + (360 / total) * i).toFixed(2)} ${c} ${c})`}
            />
          ))
        ) : (
          <>
            <circle cx={c} cy={c} r={radius} className="stroke-hero-track" strokeWidth={width} />
            {fraction > 0 && (
              <circle
                cx={c}
                cy={c}
                r={radius}
                className="stroke-hero-silver transition-[stroke-dasharray] duration-500 ease-linear motion-reduce:transition-none"
                strokeWidth={width}
                strokeLinecap="round"
                strokeDasharray={`${(circumference * fraction).toFixed(2)} ${circumference.toFixed(2)}`}
                transform={`rotate(-90 ${c} ${c})`}
              />
            )}
          </>
        )}
      </svg>
      {children && <div className="animate-soft-fade absolute inset-0 flex flex-col items-center justify-center gap-1 text-white">{children}</div>}
    </div>
  )
}

/** The number in the middle of a ring. */
export function DialNumber({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return <span className={cn('text-[min(84px,36cqw)] font-semibold leading-[0.88] tracking-[-0.03em] tabular-nums', className)}>{children}</span>
}

/** The small line under it. */
export function DialCaption({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return <span className={cn('text-base font-medium leading-5 text-hero-muted', className)}>{children}</span>
}
