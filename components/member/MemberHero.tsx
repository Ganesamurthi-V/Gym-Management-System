import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The charcoal header panel every member screen opens with. Render it right after `MemberTopBar`
 * (same colour, so the two read as one panel) and before `MemberBody`, whose white sheet covers its lower edge.
 *
 * `flow-root` keeps the first line's top margin inside the panel; without it the margin collapses
 * through and the light page shows as a thin line under the top bar. `-mt-px pt-px` tucks the panel
 * under the bar for the same reason: at screen scales like 1.1 or 1.375 the shared edge falls between two pixels.
 */
export function MemberHero({ children, className }: Readonly<{ children?: ReactNode; className?: string }>) {
  return (
    <div className={cn('-mt-px flow-root bg-hero pb-[46px] pt-px text-white', className)}>
      <div className="page-container hero-enter">{children}</div>
    </div>
  )
}

/** The screen's h1. `MemberTopBar` renders its title as plain text, so every page needs exactly one of these. */
export function HeroTitle({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return <h1 className={cn('text-[30px] font-bold leading-9 tracking-[-0.015em] text-white', className)}>{children}</h1>
}

export function HeroText({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return <p className={cn('text-base leading-[22px] text-hero-muted', className)}>{children}</p>
}

/**
 * The white sheet under the header panel. Content sits on it directly: separate rows with thin lines, and keep a
 * tinted block (`tint`) for the one thing that matters most. No cards inside.
 */
export function MemberBody({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return (
    <div className="relative -mt-6 rounded-t-3xl bg-surface-card">
      <div className={cn('page-container body-enter flex flex-col gap-[18px] pb-2 pt-[22px]', className)}>{children}</div>
    </div>
  )
}

/** Underlined tabs on the dark panel: `heroTabs` on the row, `heroTab` on each tab.
 * The line is a block, not an inset shadow: a shadow also leaks a hairline down the tab's sides at in-between screen scales. */
export const heroTabs = 'flex border-b border-[#3A3D42]'
export function heroTab(active: boolean): string {
  return cn(
    'relative flex h-11 min-w-0 flex-1 items-center justify-center whitespace-nowrap text-[15px] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white',
    active ? 'font-bold text-white after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:bg-white' : 'font-semibold text-hero-muted',
  )
}

/** Classes for a filter chip: on the dark panel, and on the sheet. */
export function heroChip(active: boolean): string {
  return cn(
    'flex h-10 min-w-0 items-center justify-center rounded-xl px-3 text-[15px]',
    active ? 'bg-hero-silver font-bold text-ink-950' : 'font-semibold text-[#D6D9DD]',
  )
}

export function pageChip(active: boolean): string {
  return cn(
    'flex h-11 min-w-0 items-center justify-center whitespace-nowrap rounded-xl px-3.5 text-[15px] font-semibold',
    active ? 'bg-emphasis text-emphasis-fg' : 'bg-slate-100 text-slate-900',
  )
}
