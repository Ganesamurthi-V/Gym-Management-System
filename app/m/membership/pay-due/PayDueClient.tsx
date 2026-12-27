'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Clock, AlertCircle } from 'lucide-react'
import { cn, formatCurrency } from '@/lib/utils'
import { DialRing } from '@/components/member/DialRing'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { DetailRows } from '@/components/member/Rows'
import type { RenewalPageData } from '@/types/renewal'
import UpiPayPanel from '../renew/UpiPayPanel'
import ProofUpload from '../renew/ProofUpload'
import { DUE_DRAFT_KEY, loadDraft, saveDraft } from '../renew/paymentDraft'
import RazorpayPayButton, { type PaymentReceipt } from '../renew/RazorpayPayButton'
import PaymentSuccess from '../renew/PaymentSuccess'
import { CheckoutBar, CheckoutBarSpacer, OrderSummary, SummaryRow } from '../renew/CheckoutParts'

const APPROVED_VISIBLE_MS = 3 * 24 * 60 * 60 * 1000

export default function PayDueClient({ data }: { data: RenewalPageData }) {
  const router = useRouter()
  const { options, pendingDue, latestDue } = data
  const upi = options.upi
  const [amountText, setAmountText] = useState(String(pendingDue))
  // A finished Razorpay payment, with the amount paid and the dues before it. Client state so it survives
  // the refresh that lowers pendingDue.
  const [paid, setPaid] = useState<{ receipt: PaymentReceipt; amount: number; dueBefore: number } | null>(null)
  // Resync when the server value changes (router.refresh after a payment is confirmed).
  const [prevDue, setPrevDue] = useState(pendingDue)
  if (prevDue !== pendingDue) {
    setPrevDue(pendingDue)
    setAmountText(String(pendingDue))
  }

  // Restore the amount if the page was reloaded while the member was in a UPI app, and keep it up to date.
  useEffect(() => {
    const d = loadDraft<{ amountText: string }>(DUE_DRAFT_KEY)
    if (d?.amountText && /^\d+$/.test(d.amountText) && Number(d.amountText) <= pendingDue) setAmountText(d.amountText)
    // Only on first load: later changes come from the member typing or from the server value above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (/^\d+$/.test(amountText)) saveDraft(DUE_DRAFT_KEY, { amountText })
  }, [amountText])

  const backLink = (
    <Link href="/m/membership" className="pill-btn">
      Back to membership
    </Link>
  )

  const recentlyApproved =
    latestDue?.status === 'approved' &&
    !!latestDue.reviewedAt &&
    Date.now() - new Date(latestDue.reviewedAt).getTime() < APPROVED_VISIBLE_MS

  if (paid) {
    const { receipt, amount: paidAmount, dueBefore } = paid
    const collected = receipt.collected ?? paidAmount
    return (
      <PaymentSuccess
        receipt={receipt}
        amount={paidAmount}
        gymName={options.gymName}
        rows={
          receipt.status === 'applied'
            ? [
                { label: 'Paid towards dues', value: formatCurrency(collected) },
                { label: 'Dues left', value: formatCurrency(Math.max(0, dueBefore - collected)) },
              ]
            : [{ label: 'Dues before payment', value: formatCurrency(dueBefore) }]
        }
      />
    )
  }

  const approvedNote = 'flex items-center gap-2 rounded-3xl border border-emerald-200 bg-emerald-50 p-4 text-[15px] font-bold text-emerald-700'
  // The header of the screens that ask for money: the balance is the page's heading.
  const duesHero = (
    <MemberHero overlap>
      <p className="mt-1 text-base leading-[22px] text-hero-muted">Pending dues</p>
      <HeroTitle className="text-[52px] leading-[60px] tracking-[-0.03em]">{formatCurrency(pendingDue)}</HeroTitle>
      <HeroText className="break-words">{options.gymName}</HeroText>
    </MemberHero>
  )

  if (pendingDue === 0) {
    return (
      <>
        <MemberHero>
          <HeroTitle>You have no pending dues</HeroTitle>
          <HeroText className="mt-0.5">Nothing to pay right now.</HeroText>
        </MemberHero>
        <MemberBody>
          {recentlyApproved && (
            <p className={approvedNote} aria-live="polite">
              <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0" />
              Your payment was confirmed.
            </p>
          )}
          {backLink}
        </MemberBody>
      </>
    )
  }

  if (latestDue?.status === 'pending') {
    return (
      <>
        <MemberHero overlap>
          <div className="flex flex-col items-center pb-1 pt-2.5 text-center" aria-live="polite">
            <DialRing size={148} value={0.5} label="Waiting">
              <Clock aria-hidden="true" className="h-11 w-11" strokeWidth={1.75} />
            </DialRing>
            <HeroTitle className="mt-[18px]">Waiting for your gym</HeroTitle>
            <HeroText className="mt-0.5">They will confirm your payment.</HeroText>
          </div>
        </MemberHero>
        <MemberBody overlap>
          <section aria-label="Your payment" className="tile-float px-[18px] py-1">
            <DetailRows rows={[{ label: 'Amount', value: formatCurrency(latestDue.amount) }]} />
          </section>
          <p className="my-1 text-center text-base leading-[23px] text-slate-500">You&apos;ll get a confirmation when it&apos;s approved.</p>
          {backLink}
        </MemberBody>
      </>
    )
  }

  // Online payment alone is enough to pay in the app; without it the UPI QR is required, as before.
  if (!upi && !options.online) {
    return (
      <>
        {duesHero}
        <MemberBody overlap>
          <section className="tile-float p-[18px]">
            <p className="text-base font-bold text-slate-900">Please pay your dues at the front desk.</p>
          </section>
          {backLink}
        </MemberBody>
      </>
    )
  }

  const trimmed = amountText.trim()
  const amount = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN
  const amountError =
    Number.isInteger(amount) && amount >= 1 && amount <= pendingDue
      ? null
      : `Enter a whole amount from ${formatCurrency(1)} to ${formatCurrency(pendingDue)}.`

  const submit = async (file: File, txn: string): Promise<string | null> => {
    if (amountError) return amountError
    try {
      const body = new FormData()
      body.append('kind', 'due')
      body.append('amount', String(amount))
      body.append('file', file)
      if (txn) body.append('transaction_id', txn)
      // No Content-Type: the browser sets the multipart boundary.
      const res = await fetch('/api/member/renewal', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        body,
      })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.success) {
        router.refresh()
        return null
      }
      return json?.error?.message ?? 'Something went wrong. Please try again.'
    } catch {
      return 'Could not reach the server. Check your connection and try again.'
    }
  }

  const stepTitle = 'text-[19px] font-bold leading-[25px] text-slate-900'
  const notice = latestDue?.status === 'rejected' || recentlyApproved

  return (
    <>
      {duesHero}
      <MemberBody overlap>
        {latestDue?.status === 'rejected' && (
          <div className="rounded-3xl border border-amber-200 bg-amber-50 p-4" role="status">
            <p className="flex items-center gap-2 text-[15px] font-bold text-amber-700">
              <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
              Your last payment was not approved
            </p>
            {latestDue.rejectReason && <p className="mt-1 break-words text-[15px] text-slate-600">{latestDue.rejectReason}</p>}
            <p className="mt-1 text-sm text-slate-500">You can try again below.</p>
          </div>
        )}
        {recentlyApproved && (
          <p className={approvedNote} role="status">
            <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0" />
            Your payment was confirmed.
          </p>
        )}

        <section aria-labelledby="amount-title" className={cn('p-[18px]', notice ? 'tile' : 'tile-float')}>
          <h2 id="amount-title" className="mb-2 text-[15px] font-semibold leading-5 text-slate-900">
            <label htmlFor="due-amount">{options.online ? 'Amount to pay' : '1. Amount to pay'}</label>
          </h2>
          <div className="flex min-h-[60px] items-center gap-3 rounded-[18px] border border-surface-border bg-surface-secondary px-4 focus-within:ring-2 focus-within:ring-emphasis">
            <input
              id="due-amount"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              aria-invalid={!!amountError}
              aria-describedby={amountError ? 'due-amount-hint due-amount-error' : 'due-amount-hint'}
              className="min-h-[56px] w-full min-w-0 flex-1 bg-transparent text-2xl font-semibold text-slate-900 focus:outline-none"
            />
            <span aria-hidden="true" className="shrink-0 text-base text-slate-500">rupees</span>
          </div>
          <p id="due-amount-hint" className="mt-1.5 text-sm leading-[19px] text-slate-500">Lower it to pay part of your dues.</p>
          {amountError && (
            <p id="due-amount-error" className="mt-1 text-[15px] font-medium text-red-600">{amountError}</p>
          )}
        </section>

        {options.online && !amountError && (
          <>
            <OrderSummary>
              <SummaryRow label="Paying now" value={formatCurrency(amount)} />
              <SummaryRow label="Left after this" value={formatCurrency(pendingDue - amount)} />
            </OrderSummary>
            <CheckoutBarSpacer />
            <CheckoutBar total={amount}>
              {/* Keyed on the balance so a partial payment leaves a fresh button for the rest. */}
              <RazorpayPayButton
                key={pendingDue}
                kind="due"
                amount={amount}
                label={`Pay ${formatCurrency(amount)}`}
                onDone={(_message, receipt) => setPaid({ receipt, amount, dueBefore: pendingDue })}
              />
            </CheckoutBar>
          </>
        )}

        {!options.online && upi && !amountError && (
          <section aria-labelledby="pay-title">
            <h2 id="pay-title" className={stepTitle}>2. Pay {formatCurrency(amount)}</h2>
            <UpiPayPanel upi={upi} amount={amount} note="Dues payment" />
          </section>
        )}

        {!options.online && (
          <section aria-labelledby="proof-title">
            <h2 id="proof-title" className={stepTitle}>3. Send your payment proof</h2>
            <ProofUpload onSubmit={submit} disabled={!!amountError} />
          </section>
        )}
      </MemberBody>
    </>
  )
}
