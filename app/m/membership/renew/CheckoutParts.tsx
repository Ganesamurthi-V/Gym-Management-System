'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ShieldCheck } from 'lucide-react'
import { cn, formatCurrency } from '@/lib/utils'

/** One line of the order summary. `strong` is the total row. */
export function SummaryRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex min-h-[50px] items-center justify-between gap-2 py-2 text-base xs:gap-4">
      <dt className={strong ? 'font-bold text-slate-900' : 'shrink-0 text-slate-500'}>{label}</dt>
      <dd className={cn('min-w-0 break-words [overflow-wrap:anywhere] text-right text-slate-900', strong ? 'text-xl font-bold' : 'font-semibold')}>{value}</dd>
    </div>
  )
}

/** The order summary card of the checkout: the line items. */
export function OrderSummary({ title = 'Order summary', className = 'tile', children }: { title?: string; className?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby="summary-title" className={cn(className, 'px-[18px] py-1')}>
      <h2 id="summary-title" className="sr-only">{title}</h2>
      <dl className="divide-y divide-surface-border">
        {children}
      </dl>
    </section>
  )
}

/**
 * The checkout's pay bar, fixed to the bottom of the screen like a store checkout. Portalled to
 * <body>: the step and card wrappers around it move with a transform while they enter, which would pin
 * a `fixed` child to the wrapper instead of the screen. The bottom nav is hidden on checkout pages
 * (BottomNav), so the bar owns the bottom edge and the safe area.
 *
 * Fits every screen: on a tablet or desktop it is as wide as the app column (42rem, centred), not
 * the whole window, and it takes its side padding from .page-container so it lines up with the
 * cards. On a short screen (a phone held sideways) the total sits beside the button. Its real height
 * (it grows with a payment message, large text or the home-indicator area) is
 * published as --checkout-bar-h for <CheckoutBarSpacer />.
 */
export function CheckoutBar({ total, children }: { total: number; children: React.ReactNode }) {
  // Portals need `document`: render nothing on the server and on the first client pass.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const barRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = barRef.current
    if (!el) return
    const root = document.documentElement
    const publish = () => root.style.setProperty('--checkout-bar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`)
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    return () => {
      ro.disconnect()
      root.style.removeProperty('--checkout-bar-h')
    }
  }, [mounted])

  if (!mounted) return null
  return createPortal(
    <div
      ref={barRef}
      className="member-motion fixed inset-x-0 bottom-0 z-[var(--z-sticky)] mx-auto w-full max-w-[42rem] rounded-t-[28px] border-t border-surface-border bg-surface-card shadow-[0_-8px_24px_-12px_rgba(23,24,26,0.18)] sm:border-x"
    >
      <div className="page-container pb-[calc(var(--pwa-safe-bottom,0px)+1rem)] pt-4 [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-[auto_minmax(0,1fr)] [@media(max-height:500px)]:items-center [@media(max-height:500px)]:gap-x-4 [@media(max-height:500px)]:pb-[calc(var(--pwa-safe-bottom,0px)+0.5rem)] [@media(max-height:500px)]:pt-2.5">
        <div className="mb-3 flex items-baseline justify-between gap-3 [@media(max-height:500px)]:mb-0 [@media(max-height:500px)]:flex-col [@media(max-height:500px)]:gap-0">
          <span className="text-base text-slate-500">Total</span>
          <span className="text-[26px] font-semibold tracking-[-0.02em] text-slate-900">{formatCurrency(total)}</span>
        </div>
        {children}
        <p className="mt-3 flex items-center justify-center gap-1.5 text-sm text-slate-500 [@media(max-height:500px)]:col-span-2 [@media(max-height:500px)]:mt-1.5">
          <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-600" />
          Secure payment with Razorpay
        </p>
      </div>
    </div>,
    document.body,
  )
}

/**
 * In-flow space so the last content can scroll clear of the bar, sized from the bar's measured
 * height. The member shell already pads the bottom of every page for the bottom nav (nav height +
 * 1.25rem + safe area, see MemberShell); only the part of the bar taller than that is added, plus a
 * 1rem gap. Before the first measurement it assumes a typical 9rem bar.
 */
export function CheckoutBarSpacer() {
  return (
    <div
      aria-hidden="true"
      style={{
        height:
          'max(0px, calc(var(--checkout-bar-h, 9rem) - var(--bottom-nav-height) - 1.25rem - var(--pwa-safe-bottom, 0px) + 1rem))',
      }}
    />
  )
}
