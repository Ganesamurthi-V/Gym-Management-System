import type { ReactNode } from 'react'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { DialRing } from '@/components/member/DialRing'
import { cn } from '@/lib/utils'

/**
 * Parts for the member loading screens (`loading.tsx` beside each page). A loading screen uses the page's own
 * shell (`MemberHero`, `MemberBody`, tiles) with these in place of the content, so nothing jumps when the
 * content arrives. Change a page's layout and its `loading.tsx` changes with it.
 */

/** One grey shape with a soft light passing over it. `dark` is for the header panel. */
export function Bone({ className, dark = false }: Readonly<{ className?: string; dark?: boolean }>) {
  return (
    <span
      className={cn(
        'skeleton block shrink-0 rounded-full after:[animation-duration:1.8s] after:[animation-timing-function:ease-in-out]',
        dark && 'bg-hero-track [--skeleton-shimmer:rgb(255_255_255/0.09)]',
        className,
      )}
    />
  )
}

/** A line of text: as tall as the text's line height (px), with a thinner bar inside. `className` sets the width. */
export function TextBone({ line, className, dark }: Readonly<{ line: number; className?: string; dark?: boolean }>) {
  return (
    <span className="flex min-w-0 items-center" style={{ height: line }}>
      <span className={cn('block max-w-full', className)} style={{ height: Math.round(line * 0.62) }}>
        <Bone dark={dark} className="h-full w-full" />
      </span>
    </span>
  )
}

/** `DialRing` with nothing filled in yet. */
export function RingBone({ size, className }: Readonly<{ size?: number; className?: string }>) {
  return <DialRing value={0} size={size} label="" className={cn('animate-pulse [&_svg]:[animation:none]', className)} />
}

/** Icon, title and detail of a `LinkRow` or a list line. */
export function RowBone({ className, detail = true }: Readonly<{ className?: string; detail?: boolean }>) {
  return (
    <div className={cn('flex min-h-[64px] items-center gap-3.5 py-2', className)}>
      <Bone className="h-[22px] w-[22px]" />
      <div className="min-w-0 flex-1">
        <TextBone line={22} className="w-32" />
        {detail && <TextBone line={19} className="w-44" />}
      </div>
    </div>
  )
}

/** Label and value lines of `DetailRows`. */
export function DetailRowsBone({ rows }: Readonly<{ rows: number }>) {
  return (
    <div className="divide-y divide-surface-border">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-[51px] items-center justify-between gap-4 py-2">
          <TextBone line={24} className={i % 2 ? 'w-16' : 'w-24'} />
          <TextBone line={24} className={i % 2 ? 'w-28' : 'w-20'} />
        </div>
      ))}
    </div>
  )
}

type Bar =
  /** A main tab. Leave `title` out when it is not known yet (the gym's name on Home). */
  | { title?: string; circles: number }
  /** A screen under a tab: the back arrow already works while it loads. */
  | { title: string; backHref: string; backLabel?: string; actions?: ReactNode }

/** The whole loading screen: the real top bar, then the page's shapes, read out once as `label`. */
export function SkeletonScreen({ label, bar, wide = false, children }: Readonly<{ label: string; bar: Bar; wide?: boolean; children: ReactNode }>) {
  return (
    <div aria-busy="true" className={wide ? 'page-wide' : undefined}>
      <span role="status" className="sr-only">{label}</span>
      {'backHref' in bar ? (
        <MemberTopBar variant="sub" {...bar} />
      ) : (
        // `MemberTopBar` without the parts that need the member: the bell and the initials.
        <div className="-mt-[env(safe-area-inset-top,0px)] bg-hero pt-[env(safe-area-inset-top,0px)] text-white">
          <div className="page-container flex h-[68px] items-center gap-1.5">
            <div className="min-w-0 flex-1">
              {bar.title ? <p className="truncate text-[17px] font-semibold">{bar.title}</p> : <TextBone dark line={24} className="w-36" />}
            </div>
            {Array.from({ length: bar.circles }, (_, i) => <Bone key={i} dark className="h-11 w-11" />)}
          </div>
        </div>
      )}
      <div aria-hidden="true">{children}</div>
    </div>
  )
}
