import { cn } from '@/lib/utils'

/** Weekly visit bars on the dark header panel, oldest first; the last bar is this week. */
export function VisitsCard({ weeks }: Readonly<{ weeks: number[] }>) {
  const max = Math.max(1, ...weeks)
  return (
    <div role="img" aria-label={`Visits per week for the last ${weeks.length} weeks, oldest first: ${weeks.join(', ')}`} className="mt-4 [--bar-max:150px] [@media(max-height:500px)]:mt-2 [@media(max-height:500px)]:[--bar-max:64px]">
      {/* --bar-max is the tallest bar; the 26px above it holds the count. */}
      <div className="flex h-[calc(var(--bar-max)+26px)] items-end gap-2 xs:gap-3">
        {weeks.map((count, i) => {
          const current = i === weeks.length - 1
          return (
            <div key={i} className={cn('flex min-w-0 flex-1 flex-col items-center gap-1.5 text-[15px] font-semibold leading-[18px]', current ? 'text-white' : 'text-hero-muted')}>
              <span>{count}</span>
              {/* A week with no visits keeps a sliver, so the bar is not simply missing. */}
              <div className={cn('w-full rounded-[9px]', current ? 'bg-white' : 'bg-hero-bar')} style={{ height: `max(4px, calc(var(--bar-max) * ${count / max}))` }} />
            </div>
          )
        })}
      </div>
      <div className="mt-2.5 flex justify-between text-sm font-medium leading-[18px] text-hero-muted">
        <span>{weeks.length} weeks ago</span>
        <span className="text-white">This week</span>
      </div>
    </div>
  )
}
