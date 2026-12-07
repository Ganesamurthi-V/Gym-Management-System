'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { CheckCircle2, Clock } from 'lucide-react'
import { spring } from '@/lib/motion'
import { cn, formatCurrency } from '@/lib/utils'
import { focusRing as focus } from './UpiPayPanel'
import Confetti from './Confetti'
import { SummaryRow } from './CheckoutParts'
import type { PaymentReceipt } from './RazorpayPayButton'

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
  })

/**
 * The "order completed" screen after a Razorpay payment: a check mark, the amount, and a receipt the
 * member can show at the desk. Confetti only when the payment was applied; a payment sent to the gym
 * for review gets a calm amber state instead, because nothing has been renewed yet.
 */
export default function PaymentSuccess({
  receipt,
  amount,
  gymName,
  rows,
}: {
  receipt: PaymentReceipt
  amount: number
  gymName: string
  /** Order-specific lines (plan, duration, valid until / paid towards dues, dues left). */
  rows: { label: string; value: string }[]
}) {
  const applied = receipt.status === 'applied'
  return (
    <div className="space-y-5 pb-4">
      {applied && <Confetti />}

      <div className="flex flex-col items-center pt-4 text-center" role="status" aria-live="polite">
        <motion.span
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={spring}
          className={cn(
            'flex h-20 w-20 items-center justify-center rounded-full',
            applied ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600',
          )}
        >
          {applied ? <CheckCircle2 aria-hidden="true" className="h-11 w-11" /> : <Clock aria-hidden="true" className="h-11 w-11" />}
        </motion.span>
        <h2 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
          {applied ? 'Payment successful' : 'Payment received'}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {applied
            ? receipt.kind === 'renewal' ? 'Your membership is renewed.' : 'Your dues are updated.'
            : `${gymName || 'Your gym'} will confirm it shortly.`}
        </p>
        <p className="mt-4 text-4xl font-bold tracking-tight text-slate-900">{formatCurrency(amount)}</p>
        <p className="text-xs text-slate-500">Paid to {gymName || 'your gym'}</p>
      </div>

      <motion.section
        aria-labelledby="receipt-title"
        initial={{ y: 16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ ...spring, delay: 0.15 }}
        className="tile p-4"
      >
        <h3 id="receipt-title" className="text-xs font-bold uppercase tracking-widest text-slate-500">Order summary</h3>
        <dl className="mt-3 space-y-2">
          {rows.map((r) => <SummaryRow key={r.label} label={r.label} value={r.value} />)}
          <SummaryRow label="Paid on" value={fmtDateTime(receipt.confirmedAt)} />
          {receipt.orderId && (
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-sm text-slate-500">Order ID</dt>
              <dd className="break-all text-right font-mono text-xs font-semibold text-slate-800">{receipt.orderId}</dd>
            </div>
          )}
          <SummaryRow label="Amount paid" value={formatCurrency(amount)} strong />
        </dl>
      </motion.section>

      <div className="space-y-2">
        <Link
          href="/m/membership"
          className={cn('flex min-h-[52px] w-full items-center justify-center rounded-full bg-brand-500 px-5 text-base font-bold text-white', focus)}
        >
          Back to membership
        </Link>
        <Link
          href="/m/home"
          className={cn('flex min-h-[48px] w-full items-center justify-center rounded-full border border-surface-border bg-surface-card px-5 text-sm font-bold text-slate-700', focus)}
        >
          Go to home
        </Link>
      </div>
    </div>
  )
}
