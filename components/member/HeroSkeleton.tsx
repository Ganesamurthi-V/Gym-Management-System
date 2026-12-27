import { cn } from '@/lib/utils'

/**
 * Loading shell shaped like the member screens: dark header panel, then cards. The panel is the
 * real colour, so the page does not flash light before it arrives.
 */
export function HeroSkeleton({
  label,
  dial = false,
  cards = ['h-24', 'h-40'],
}: Readonly<{ label: string; dial?: boolean; cards?: readonly string[] }>) {
  const bar = 'animate-pulse rounded-full bg-hero-track'
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="-mt-[env(safe-area-inset-top,0px)] rounded-b-[36px] bg-hero pb-[68px] pt-[env(safe-area-inset-top,0px)]">
        <div className="page-container">
          <div className="flex h-[68px] items-center justify-between">
            <div className={cn(bar, 'h-5 w-36')} />
            <div className={cn(bar, 'h-11 w-11')} />
          </div>
          {dial ? (
            <div className="flex flex-col items-center gap-6 pb-2 pt-1">
              <div className={cn(bar, 'h-8 w-56')} />
              <div className="h-[208px] w-[208px] animate-pulse rounded-full border-[12px] border-hero-track" />
            </div>
          ) : (
            <div className="space-y-3 pb-2">
              <div className={cn(bar, 'h-8 w-52')} />
              <div className={cn(bar, 'h-4 w-36')} />
            </div>
          )}
        </div>
      </div>
      <div className="page-container relative -mt-11 flex flex-col gap-3.5">
        {cards.map((height, i) => (
          <div key={i} className={cn('tile animate-pulse', i === 0 && 'tile-float', height)} />
        ))}
      </div>
    </div>
  )
}
