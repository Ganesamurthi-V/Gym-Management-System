import { chartPoints, niceRange, scaleX, scaleY, shortDate, fmtNum } from '@/lib/progress/chart'

interface Props {
  /** Newest first, as returned by getBodyLogs(). */
  logs: { loggedOn: string; weightKg: number | null }[]
}

const W = 314
const H = 88
const L = 8
const R = 10
const T = 10
const B = 10

export function WeightChart({ logs }: Props) {
  const pts = chartPoints(logs)
  if (pts.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center text-[15px] text-slate-500">
        Log your weight to see the trend.
      </div>
    )
  }

  const { min, max } = niceRange(pts.map((p) => p.value))
  const first = pts[0]
  const last = pts[pts.length - 1]
  const xy = pts.map((p) => ({
    x: scaleX(p.date, first.date, last.date, L, W - R),
    y: scaleY(p.value, min, max, T, H - B),
  }))
  const label =
    pts.length === 1
      ? `Weight ${fmtNum(last.value)} kg on ${shortDate(last.date)}`
      : `Weight from ${fmtNum(first.value)} kg on ${shortDate(first.date)} to ${fmtNum(last.value)} kg on ${shortDate(last.date)}`

  return (
    <div className="mt-2 animate-rise-in">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={label}>
        {xy.length > 1 && (
          <polyline
            points={xy.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            className="stroke-emphasis"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
        <circle cx={xy[xy.length - 1].x} cy={xy[xy.length - 1].y} r="6.5" className="fill-emphasis stroke-surface-card" strokeWidth="3" />
      </svg>
      <div aria-hidden="true" className="mt-1 flex justify-between gap-3 text-sm leading-[18px] text-slate-500">
        <span>{shortDate(first.date)}, {fmtNum(first.value)} kg</span>
        {pts.length > 1 && <span>{shortDate(last.date)}</span>}
      </div>
    </div>
  )
}
