'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { spring } from '@/lib/motion'
import { cn } from '@/lib/utils'

// A horizontal swipe shorter than this, or more vertical than horizontal, is a scroll, not a page switch.
const SWIPE_MIN_PX = 60
// Swipes starting this close to a screen edge belong to the OS back/forward gesture.
const EDGE_PX = 24

/** True when the touch starts inside something that scrolls sideways (board tabs, rails) or a dialog. */
function ownsHorizontalTouch(target: EventTarget | null): boolean {
  for (let el = target instanceof Element ? target : null; el && el !== document.body; el = el.parentElement) {
    if (el.getAttribute('role') === 'dialog') return true
    const overflowX = getComputedStyle(el).overflowX
    if ((overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth) return true
  }
  return false
}

/**
 * Segmented link switch between sibling member screens; the active pill slides between segments.
 * Swiping left / right anywhere on the page moves to the next / previous segment.
 */
export function SectionSwitch({
  items,
  className,
}: Readonly<{ items: ReadonlyArray<{ href: string; label: string }>; className?: string }>) {
  const pathname = usePathname()
  const router = useRouter()
  const activeIndex = items.findIndex(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
  const prevHref = activeIndex > 0 ? items[activeIndex - 1].href : null
  const nextHref = activeIndex >= 0 && activeIndex < items.length - 1 ? items[activeIndex + 1].href : null

  useEffect(() => {
    let start: { x: number; y: number } | null = null
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0]
      start = e.touches.length === 1 && t.clientX > EDGE_PX && t.clientX < window.innerWidth - EDGE_PX
        && !ownsHorizontalTouch(e.target)
        ? { x: t.clientX, y: t.clientY }
        : null
    }
    const onEnd = (e: TouchEvent) => {
      if (!start) return
      const t = e.changedTouches[0]
      const dx = t.clientX - start.x
      const dy = t.clientY - start.y
      start = null
      if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 2) return
      const href = dx < 0 ? nextHref : prevHref
      if (href) router.push(href)
    }
    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchend', onEnd, { passive: true })
    return () => {
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchend', onEnd)
    }
  }, [prevHref, nextHref, router])

  return (
    // Drawn on the dark header panel, so it uses the literal `hero` colours.
    <div className={cn('flex gap-1 rounded-full bg-hero-raised p-1', className)}>
      {items.map(({ href, label }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`)
        return (
          <Link
            key={href}
            href={href}
            prefetch
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative flex min-h-11 flex-1 items-center justify-center rounded-full px-3 text-[15px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white',
              active ? 'font-bold text-ink-950' : 'font-semibold text-[#D6D9DD]',
            )}
          >
            {active && (
              <motion.span
                layoutId="member-section-switch"
                transition={spring}
                className="absolute inset-0 rounded-full bg-hero-silver"
              />
            )}
            <span className="relative truncate">{label}</span>
          </Link>
        )
      })}
    </div>
  )
}
