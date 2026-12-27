import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The charcoal header panel every member screen opens with. Render it right after `MemberTopBar`
 * (same colour, so the two read as one panel) and before `MemberBody`.
 *
 * `flow-root` keeps the first line's top margin inside the panel; without it the margin collapses
 * through and the light page shows as a thin line under the top bar.
 *
 * `overlap` leaves room at the bottom for the first card of an overlapping `MemberBody`.
 */
export function MemberHero({
  children,
  overlap = false,
  className,
}: Readonly<{ children?: ReactNode; overlap?: boolean; className?: string }>) {
  return (
    <div className={cn('flow-root rounded-b-[36px] bg-hero text-white', overlap ? 'pb-[68px]' : 'pb-6', className)}>
      <div className="page-container hero-enter">{children}</div>
    </div>
  )
}

/** The screen's h1. `MemberTopBar` renders its title as plain text, so every page needs exactly one of these. */
export function HeroTitle({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return <h1 className={cn('text-[28px] font-semibold leading-[34px] tracking-[-0.015em] text-white', className)}>{children}</h1>
}

export function HeroText({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return <p className={cn('text-base leading-[22px] text-hero-muted', className)}>{children}</p>
}

/** Cards under the header panel, 14px apart. With `overlap` the first one sits on the panel's lower edge. */
export function MemberBody({
  children,
  overlap = false,
  className,
}: Readonly<{ children: ReactNode; overlap?: boolean; className?: string }>) {
  return (
    <div className={cn('page-container body-enter relative flex flex-col gap-3.5 pb-2', overlap ? '-mt-11' : 'pt-4', className)}>
      {children}
    </div>
  )
}

/** Pill classes for a filter or tab: on the dark panel, and on the page. */
export function heroChip(active: boolean): string {
  return cn(
    'flex h-11 min-w-0 items-center justify-center rounded-full px-3 text-[15px]',
    active ? 'bg-hero-silver font-bold text-ink-950' : 'bg-hero-raised font-semibold text-[#D6D9DD]',
  )
}

export function pageChip(active: boolean): string {
  return cn(
    'flex h-11 min-w-0 items-center justify-center rounded-full px-4 text-[15px]',
    active ? 'bg-emphasis font-bold text-emphasis-fg' : 'border border-surface-border bg-surface-card font-semibold text-slate-700',
  )
}
