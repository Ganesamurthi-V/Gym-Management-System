'use client'

import { useEffect, type MouseEvent } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { spring } from '@/lib/motion'
import { canSlidePages, slideToPage, slidingPage } from '@/lib/member/pageSlide'
import { cn } from '@/lib/utils'

// A horizontal swipe shorter than this, or more vertical than horizontal, is a scroll, not a page switch.
const SWIPE_MIN_PX = 60
// Swipes starting this close to a screen edge belong to the OS back/forward gesture.
const EDGE_PX = 24
// Movement before the page starts to follow the finger, once it is clear the touch is not a scroll.
const FOLLOW_FROM_PX = 10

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
 * Swiping left / right anywhere on the page moves to the next / previous segment: the page follows the finger,
 * then slides off while the other one comes in.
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
    // The page, while it is following the finger.
    let moving: HTMLElement | null = null
    const putBack = () => {
      moving?.animate([{ transform: moving.style.transform }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)' })
      moving?.style.removeProperty('transform')
      moving = null
    }
    const onStart = (e: TouchEvent) => {
      // A second finger landed mid-swipe.
      putBack()
      const t = e.touches[0]
      start = e.touches.length === 1 && t.clientX > EDGE_PX && t.clientX < window.innerWidth - EDGE_PX
        && !ownsHorizontalTouch(e.target)
        ? { x: t.clientX, y: t.clientY }
        : null
    }
    const onMove = (e: TouchEvent) => {
      if (!start) return
      const dx = e.touches[0].clientX - start.x
      if (!moving) {
        const dy = Math.abs(e.touches[0].clientY - start.y)
        if (Math.max(Math.abs(dx), dy) < FOLLOW_FROM_PX) return
        // A scroll: leave this touch alone.
        if (dy > Math.abs(dx)) {
          start = null
          return
        }
        // Still too diagonal to tell.
        if (Math.abs(dx) < dy * 2 || !canSlidePages()) return
        moving = slidingPage()
      }
      // Nothing to show on that side, so the page does not move that way.
      const x = (dx < 0 ? nextHref : prevHref) ? dx : 0
      if (moving) moving.style.transform = `translateX(${x}px)`
    }
    const onCancel = () => {
      start = null
      putBack()
    }
    const onEnd = (e: TouchEvent) => {
      if (!start) return
      const t = e.changedTouches[0]
      const dx = t.clientX - start.x
      const dy = t.clientY - start.y
      start = null
      const href = dx < 0 ? nextHref : prevHref
      if (!href || Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 2) {
        putBack()
        return
      }
      slideToPage(href, router.push, dx < 0 ? 1 : -1, moving ? dx : 0)
      moving = null
    }
    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchmove', onMove, { passive: true })
    document.addEventListener('touchend', onEnd, { passive: true })
    document.addEventListener('touchcancel', onCancel, { passive: true })
    return () => {
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', onCancel)
      putBack()
    }
  }, [prevHref, nextHref, router])

  // A tap makes the same move as a swipe. Taps meant for a new tab stay with the browser.
  const onTap = (e: MouseEvent, index: number) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || index === activeIndex || !canSlidePages()) return
    e.preventDefault()
    slideToPage(items[index].href, router.push, index > activeIndex ? 1 : -1)
  }

  return (
    // Drawn on the dark header panel, so it uses the literal `hero` colours.
    // `data-steady`: no entrance fade, so only the pill moves between the sibling screens.
    <div data-steady className={cn('flex gap-1 rounded-full bg-hero-raised p-1', className)}>
      {items.map(({ href, label }, index) => {
        const active = pathname === href || pathname.startsWith(`${href}/`)
        return (
          <Link
            key={href}
            href={href}
            prefetch
            onClick={(e) => onTap(e, index)}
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
