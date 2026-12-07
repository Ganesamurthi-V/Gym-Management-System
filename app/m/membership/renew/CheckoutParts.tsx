'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ShieldCheck } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import RazorpayLogo from '@/components/razorpay/RazorpayLogo'

/** One line of the order summary. `strong` is the total row. */
export function SummaryRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return strong ? (
    <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-dashed border-surface-border pt-3">
      <dt className="text-base font-bold text-slate-900">{label}</dt>
      <dd className="text-2xl font-bold tracking-tight text-slate-900">{value}</dd>
    </div>
  ) : (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="text-right text-sm font-semibold text-slate-800">{value}</dd>
    </div>
  )
}

/** The order summary card of the checkout: the line items. */
export function OrderSummary({ title = 'Order summary', children }: { title?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby="summary-title" className="tile p-4">
      <h2 id="summary-title" className="text-xs font-bold uppercase tracking-widest text-slate-500">{title}</h2>
      <dl className="mt-3 space-y-2">
        {children}
      </dl>
    </section>
  )
}

/**
 * The checkout's pay bar, fixed to the bottom of the screen like a store checkout. Portalled to
 * <body>: the member page wrapper keeps a transform from its enter animation, which would pin a
 * `fixed` child to the wrapper instead of the screen. The bottom nav is hidden on checkout pages
 * (BottomNav), so the bar owns the bottom edge and the safe area.
 *
 * Fits every screen: on a tablet or desktop it is as wide as the app column (max-w-lg, centred), not
 * the whole window, and its side padding matches .page-container at each breakpoint so it lines up
 * with the cards. Its real height (it grows with a payment message, large text or the home-indicator
 * area) is published as --checkout-bar-h for <CheckoutBarSpacer />.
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
      className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] mx-auto w-full max-w-lg border-t border-surface-border bg-surface-card/95 shadow-[0_-8px_24px_-12px_rgba(2,6,23,0.25)] backdrop-blur-md sm:rounded-t-3xl sm:border-x"
    >
      <div className="px-4 pb-[calc(var(--pwa-safe-bottom,0px)+0.75rem)] pt-3 xs:px-5 sm:px-6">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <span className="text-sm text-slate-500">Total</span>
          <span className="text-xl font-bold tracking-tight text-slate-900">{formatCurrency(total)}</span>
        </div>
        {children}
        <p className="mt-2 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-xs font-semibold text-slate-500">
          <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-600" />
          Secure with
          <RazorpayLogo title="Razorpay" className="h-3.5 w-auto text-slate-900" />
        </p>
      </div>
    </div>,
    document.body,
  )
}

/**
 * In-flow space so the last content can scroll clear of the bar, sized from the bar's measured
 * height. The member shell already pads the bottom of every page for the bottom nav (nav height +
 * 1.75rem + safe area, see MemberShell); only the part of the bar taller than that is added, plus a
 * 1rem gap. Before the first measurement it assumes a typical 9rem bar.
 */
export function CheckoutBarSpacer() {
  return (
    <div
      aria-hidden="true"
      style={{
        height:
          'max(0px, calc(var(--checkout-bar-h, 9rem) - var(--bottom-nav-height) - 1.75rem - var(--pwa-safe-bottom, 0px) + 1rem))',
      }}
    />
  )
}
