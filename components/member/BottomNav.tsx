'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createLucideIcon, Home, Trophy, User } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { recordPath, rootTab } from '@/lib/member/backTrail'
import { cn } from '@/lib/utils'

// Lucide's own versions are a tilted dumbbell and a chart with axes; the menu uses these plainer shapes.
const Barbell = createLucideIcon('Barbell', [['path', { d: 'M2 12h20M6 6v12M9 8v8M18 6v12M15 8v8', key: 'barbell' }]])
const Bars = createLucideIcon('Bars', [['path', { d: 'M5 20V11M12 20V4M19 20v-6', key: 'bars' }]])

/**
 * Five tabs, each with its label. Workout is the raised round button in the middle: it is what members open the
 * app for. A screen without a tab lights the tab it was opened from; `alsoFor` is the tab for a direct visit.
 */
const navItems: ReadonlyArray<{
  href: string
  label: string
  icon: typeof Home
  raised?: boolean
  alsoFor?: readonly string[]
}> = [
  { href: '/m/home', label: 'Home', icon: Home, alsoFor: ['/m/attendance', '/m/notifications'] },
  { href: '/m/progress', label: 'Progress', icon: Bars },
  { href: '/m/workout', label: 'Workout', icon: Barbell, raised: true },
  { href: '/m/rewards', label: 'Rewards', icon: Trophy, alsoFor: ['/m/leaderboard'] },
  { href: '/m/profile', label: 'Account', icon: User, alsoFor: ['/m/membership'] },
]

// Checkout pages own the bottom edge with their pay bar, like a store checkout: no tabs to tap away to
// mid-payment, and nothing floating over the Pay button.
const CHECKOUT_PATHS = ['/m/membership/renew', '/m/membership/pay-due']

const SLIDE_MS = 420
// `--ease-in-out-soft` in globals.css, spelled out because element.animate() cannot read a CSS variable.
const SLIDE_EASE = 'cubic-bezier(0.45, 0, 0.25, 1)'

export function BottomNav() {
  const pathname = usePathname()
  const barRef = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null)
  // The tab the open screen was reached from; null on the server and after a reload.
  const [openedFrom, setOpenedFrom] = useState<string | null>(null)
  const hidden = CHECKOUT_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))

  // The bar stays mounted across the member app, so it also keeps the trail that Back follows.
  useLayoutEffect(() => setOpenedFrom(rootTab(recordPath(pathname), pathname)), [pathname])

  const isUnder = (base: string) => pathname === base || pathname.startsWith(`${base}/`)
  const current =
    navItems.find((item) => item.href === pathname) ??
    navItems.find((item) => item.href === openedFrom) ??
    navItems.find((item) => isUnder(item.href)) ??
    navItems.find((item) => item.alsoFor?.some(isUnder))
  const currentHref = current?.href

  // The active pill is one element that only ever changes `left` and `width` inside the bar, so it cannot leave
  // it. A framer `layoutId` measures against the page: opening a shorter page (its loading screen) while scrolled
  // down clamps the scroll, and the pill flew in from far below the menu.
  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar) return
    // The raised button marks itself with a ring, so the pill leaves while Workout is open.
    const tab = bar.querySelector<HTMLElement>('[aria-current="page"]:not([data-raised])')
    const place = () => setPill(tab && { left: tab.offsetLeft, width: tab.offsetWidth })
    place()
    const resize = new ResizeObserver(place)
    resize.observe(bar)
    return () => resize.disconnect()
  }, [currentHref, hidden])

  if (hidden) return null

  return (
    <nav
      aria-label="Primary navigation"
      // Floats 16px above the safe area. `--bottom-nav-height` (theme.css) covers the pill and that gap, so
      // MemberShell's padding and anything pinned above the menu stay clear of it.
      className="pointer-events-none fixed inset-x-0 [view-transition-name:member-nav] bottom-[calc(var(--pwa-safe-bottom,0px)+1rem)] [@media(max-height:500px)]:bottom-[calc(var(--pwa-safe-bottom,0px)+0.5rem)] z-[var(--z-sticky)] flex justify-center"
    >
      <div ref={barRef} className="pointer-events-auto relative flex h-[66px] w-[min(calc(100%-2rem),26rem)] items-center md:w-[30rem] [@media(max-height:500px)]:h-[54px] [@media(max-height:500px)]:p-1 gap-0.5 rounded-full border border-surface-border bg-surface-card p-1.5 shadow-[0_14px_30px_-6px_rgba(23,24,26,0.26),0_2px_6px_rgba(23,24,26,0.08)]">
        {pill && (
          <span
            aria-hidden="true"
            className="absolute inset-y-1.5 rounded-full bg-emphasis [@media(max-height:500px)]:inset-y-1"
            style={{ ...pill, transition: `left ${SLIDE_MS}ms ${SLIDE_EASE}, width ${SLIDE_MS}ms ${SLIDE_EASE}` }}
          />
        )}
        {navItems.map(({ href, label, icon: Icon, raised }) => {
          const active = href === currentHref
          return (
            <Link
              key={href}
              href={href}
              // Explicitly prefetch every tab. Next.js only prefetches dynamic
              // routes when `prefetch` is set to `true`, so the default was a
              // no-op here and each tap paid a full cold server round trip.
              // With this, the RSC payload is already in the Router Cache by
              // the time the user taps.
              prefetch
              aria-current={active ? 'page' : undefined}
              data-raised={raised || undefined}
              className={cn(
                'relative flex h-[52px] min-w-0 flex-1 flex-col items-center rounded-full text-xs font-bold leading-[15px] transition-colors duration-300 [@media(max-height:500px)]:h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis',
                raised ? 'justify-end pb-[6.5px] [@media(max-height:500px)]:pb-0' : 'justify-center gap-0.5 [@media(max-height:500px)]:gap-0',
                active ? (raised ? 'text-slate-900' : 'text-emphasis-fg') : 'text-slate-500',
                // Until the pill is measured (server render, first paint) the tab carries its own fill.
                active && !raised && !pill && 'bg-emphasis',
              )}
            >
              {raised ? (
                <span
                  className={cn(
                    'absolute bottom-[27px] flex h-14 w-14 items-center justify-center rounded-full border-[3px] border-surface-card bg-emphasis text-emphasis-fg transition-transform active:scale-95 [@media(max-height:500px)]:bottom-[17px] [@media(max-height:500px)]:h-11 [@media(max-height:500px)]:w-11',
                    active
                      ? 'shadow-[0_0_0_2px_rgb(var(--c-emphasis)),0_6px_14px_-4px_rgba(23,24,26,0.35)]'
                      : 'shadow-[0_6px_14px_-4px_rgba(23,24,26,0.35)]',
                  )}
                >
                  <Icon aria-hidden="true" className="h-[26px] w-[26px]" strokeWidth={2} />
                </span>
              ) : (
                <Icon aria-hidden="true" className="relative h-[22px] w-[22px] shrink-0" strokeWidth={2} />
              )}
              <span className="relative">{label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
