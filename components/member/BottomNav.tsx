'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createLucideIcon, Home, Trophy } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

// Lucide's own versions are a tilted dumbbell and a chart with axes; the menu uses these plainer shapes.
const Barbell = createLucideIcon('Barbell', [['path', { d: 'M2 12h20M6 6v12M9 8v8M18 6v12M15 8v8', key: 'barbell' }]])
const Bars = createLucideIcon('Bars', [['path', { d: 'M5 20V11M12 20V4M19 20v-6', key: 'bars' }]])

/**
 * Four tabs keep each target wide on a 360px phone, so the active tab has room
 * for icon + label. Profile has no tab: it is reached from the avatar in
 * `MemberTopBar`. The leaderboard has no tab either; it is reached from cards
 * on Home and Rewards, and `alsoActiveFor` keeps the Rewards tab lit while it
 * is open so the member still sees where they are.
 */
const navItems: ReadonlyArray<{
  href: string
  label: string
  icon: typeof Home
  alsoActiveFor?: readonly string[]
}> = [
  { href: '/m/home', label: 'Home', icon: Home },
  { href: '/m/workout', label: 'Workout', icon: Barbell, alsoActiveFor: ['/m/progress/workouts'] },
  { href: '/m/progress', label: 'Progress', icon: Bars },
  { href: '/m/rewards', label: 'Rewards', icon: Trophy, alsoActiveFor: ['/m/leaderboard'] },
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
  const iconLefts = useRef<number[]>([])
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null)
  const hidden = CHECKOUT_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))

  const isUnder = (base: string) => pathname === base || pathname.startsWith(`${base}/`)
  // `alsoActiveFor` wins: workout history lives under /m/progress but belongs to Workout.
  const current =
    navItems.find((item) => item.alsoActiveFor?.some(isUnder)) ?? navItems.find((item) => isUnder(item.href))
  const currentHref = current?.href

  // The active pill is one element that only ever changes `left` and `width` inside the bar, so it cannot leave
  // it. A framer `layoutId` measures against the page: opening a shorter page (its loading screen) while scrolled
  // down clamps the scroll, and the pill flew in from far below the menu.
  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const tab = bar.querySelector<HTMLElement>('[aria-current="page"]')
    const place = () => setPill(tab && { left: tab.offsetLeft, width: tab.offsetWidth })
    place()

    // The tab widths change with the active tab; slide each icon sideways from where it was.
    const icons = Array.from(bar.querySelectorAll<SVGElement>('a > svg'))
    const barLeft = bar.getBoundingClientRect().left
    const lefts = icons.map((icon) => icon.getBoundingClientRect().left - barLeft)
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      icons.forEach((icon, i) => {
        const dx = (iconLefts.current[i] ?? lefts[i]) - lefts[i]
        if (dx) icon.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: SLIDE_MS, easing: SLIDE_EASE })
      })
    }
    iconLefts.current = lefts

    const resize = new ResizeObserver(place)
    resize.observe(bar)
    if (tab) resize.observe(tab)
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
        {navItems.map(({ href, label, icon: Icon }) => {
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
              aria-label={label}
              // Icons only, except the active tab. The bar is as wide as the cards on a phone; the tabs share that width.
              className={cn(
                'relative flex h-[52px] items-center [@media(max-height:500px)]:h-11 justify-center gap-2 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis',
                active ? 'min-w-max flex-[1.6] pl-4 pr-5 text-[15px] font-bold text-emphasis-fg' : 'min-w-0 flex-1 text-slate-500',
                // Until the pill is measured (server render, first paint) the tab carries its own fill.
                active && !pill && 'bg-emphasis',
              )}
            >
              <Icon aria-hidden="true" className="relative h-[23px] w-[23px] shrink-0" strokeWidth={2} />
              {active && <span className="relative animate-soft-fade leading-none">{label}</span>}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
