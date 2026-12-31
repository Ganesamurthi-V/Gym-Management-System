'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { Check, Clock } from 'lucide-react'
import { DialRing } from '@/components/member/DialRing'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { spring } from '@/lib/motion'
import { formatCurrency } from '@/lib/utils'
import Confetti from './Confetti'
import { OrderSummary, SummaryRow } from './CheckoutParts'
import type { PaymentReceipt } from './RazorpayPayButton'

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
  })

/**
 * The "order completed" screen after a Razorpay payment: a check mark, the amount, and a receipt the
 * member can show at the desk. Confetti only when the payment was applied; a payment sent to the gym
 * for review gets a calm waiting state instead, because nothing has been renewed yet.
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
    <>
      {applied && <Confetti />}

      {/* No top bar here; the panel takes its place, up under the status bar. */}
      <MemberHero className="-mt-[env(safe-area-inset-top,0px)] pt-[env(safe-area-inset-top,0px)]">
        <div className="flex flex-col items-center pt-7 text-center [@media(max-height:500px)]:pt-4" role="status" aria-live="polite">
          <motion.div initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring}>
            <DialRing size={128} value={applied ? 1 : 0.5} label={applied ? 'Paid' : 'Waiting'}>
              {applied
                ? <Check aria-hidden="true" className="h-11 w-11" strokeWidth={2.5} />
                : <Clock aria-hidden="true" className="h-10 w-10" />}
            </DialRing>
          </motion.div>
          <HeroTitle className="mt-4">{applied ? 'Payment successful' : 'Payment received'}</HeroTitle>
          <HeroText className="mt-0.5">
            {applied
              ? receipt.kind === 'renewal' ? 'Your membership is renewed.' : 'Your dues are updated.'
              : `${gymName || 'Your gym'} will confirm it shortly.`}
          </HeroText>
          <p className="mt-1.5 break-words text-[44px] font-bold leading-[50px] tracking-[-0.02em]">{formatCurrency(amount)}</p>
        </div>
      </MemberHero>

      <MemberBody>
        <motion.div data-steady initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring, delay: 0.15 }}>
          <OrderSummary title="Receipt">
            {rows.map((r) => <SummaryRow key={r.label} label={r.label} value={r.value} />)}
            <SummaryRow label="Paid to" value={gymName || 'your gym'} />
            <SummaryRow label="Paid on" value={fmtDateTime(receipt.confirmedAt)} />
            {receipt.orderId && <SummaryRow label="Order ID" value={receipt.orderId} />}
          </OrderSummary>
        </motion.div>

        <Link href="/m/membership" className="pill-btn">Back to membership</Link>
        <Link href="/m/home" className="pill-btn-outline">Go to home</Link>
      </MemberBody>
    </>
  )
}
