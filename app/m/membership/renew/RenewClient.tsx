'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import posthog from 'posthog-js'
import { Check, Clock, AlertCircle } from 'lucide-react'
import { DialRing } from '@/components/member/DialRing'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { DetailRows } from '@/components/member/Rows'
import { formatCurrency } from '@/lib/utils'
import type { RenewalCategory, RenewalPageData, RenewalPlanOption } from '@/types/renewal'
import UpiPayPanel from './UpiPayPanel'
import ProofUpload from './ProofUpload'
import { RENEW_DRAFT_KEY, loadDraft, saveDraft } from './paymentDraft'
import type { PaymentReceipt } from './RazorpayPayButton'
import RenewStepper from './RenewStepper'
import PaymentSuccess from './PaymentSuccess'

const APPROVED_VISIBLE_MS = 3 * 24 * 60 * 60 * 1000

const durationLabel = (m: number) => (m === 1 ? '1 month' : `${m} months`)
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

const CATEGORIES: { key: RenewalCategory; label: string }[] = [
  { key: 'strength', label: 'Strength' },
  { key: 'cardio', label: 'Cardio' },
  { key: 'both', label: 'Strength and cardio' },
]

export default function RenewClient({ data }: { data: RenewalPageData }) {
  const router = useRouter()
  const { options, latest } = data

  const [categoryPick, setCategoryPick] = useState<RenewalCategory | null>(null)
  const [planKey, setPlanKey] = useState<string | null>(null)
  // Set once a Razorpay payment is applied or sent for review, with the plan it paid for. Kept in client
  // state because an online payment creates no renewal request, so the refreshed server data alone would
  // show the plan picker again.
  const [paid, setPaid] = useState<{ receipt: PaymentReceipt; plan: RenewalPlanOption } | null>(null)

  // Restore the member's choice if the page was reloaded while they were in a UPI app, and keep it up to date.
  useEffect(() => {
    const d = loadDraft<{ categoryPick: RenewalCategory | null; planKey: string | null }>(RENEW_DRAFT_KEY)
    if (!d) return
    if (d.categoryPick) setCategoryPick(d.categoryPick)
    if (d.planKey) setPlanKey(d.planKey)
  }, [])
  useEffect(() => {
    if (planKey) saveDraft(RENEW_DRAFT_KEY, { categoryPick, planKey })
  }, [categoryPick, planKey])

  const categories = CATEGORIES.filter((c) => options.plans.some((p) => p.category === c.key))
  // One category only: pick it automatically and skip the category step.
  const category = categories.length === 1 ? categories[0].key : categoryPick
  const plans = options.plans.filter((p) => p.category === category)
  const plan = plans.find((p) => p.key === planKey) ?? null
  const upi = options.upi

  // --- terminal / blocked states ---
  if (paid) {
    const { receipt, plan: p } = paid
    return (
      <PaymentSuccess
        receipt={receipt}
        amount={p.price}
        gymName={options.gymName}
        rows={[
          { label: 'Plan', value: p.name },
          { label: 'Duration', value: durationLabel(p.months) },
          ...(receipt.status === 'applied' && receipt.endDate ? [{ label: 'Valid until', value: fmtDate(receipt.endDate) }] : []),
        ]}
      />
    )
  }

  if (latest?.status === 'pending') {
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
          <section aria-label="Your request" className="tile-float px-[18px] py-1">
            <DetailRows
              rows={[
                { label: 'Plan', value: latest.planName },
                { label: 'Amount', value: formatCurrency(latest.amount) },
                { label: 'Submitted', value: fmtDate(latest.createdAt) },
              ]}
            />
          </section>
          <p className="my-1 text-center text-base leading-[23px] text-slate-500">
            You&apos;ll get a WhatsApp message when it&apos;s approved.
          </p>
          <Link href="/m/membership" className="pill-btn">Back to membership</Link>
        </MemberBody>
      </>
    )
  }

  if (
    latest?.status === 'approved' &&
    latest.reviewedAt &&
    Date.now() - new Date(latest.reviewedAt).getTime() < APPROVED_VISIBLE_MS
  ) {
    return (
      <>
        <MemberHero overlap={false}>
          <div className="flex flex-col items-center pt-2.5 text-center" aria-live="polite">
            <DialRing size={128} value={1} label="Approved">
              <Check aria-hidden="true" className="h-11 w-11" strokeWidth={2.5} />
            </DialRing>
            <HeroTitle className="mt-4">Your membership was renewed.</HeroTitle>
          </div>
        </MemberHero>
        <MemberBody>
          <Link href="/m/membership" className="pill-btn">Back to membership</Link>
        </MemberBody>
      </>
    )
  }

  // Online payment alone is enough to renew in the app; without it the UPI QR is required, as before.
  if (options.plans.length === 0 || (!upi && !options.online)) {
    return (
      <>
        <MemberHero>
          <HeroTitle>Online renewal isn&apos;t available</HeroTitle>
          <HeroText className="mt-0.5 break-words">{options.gymName}</HeroText>
        </MemberHero>
        <MemberBody>
          <section className="tile p-[18px]">
            <p className="text-base text-slate-500">
              Your gym hasn&apos;t set up online renewal yet. Please renew at the front desk.
            </p>
          </section>
          <Link href="/m/membership" className="pill-btn">Back to membership</Link>
        </MemberBody>
      </>
    )
  }

  const submit = async (file: File, txn: string): Promise<string | null> => {
    if (!plan) return 'Please choose a plan.'
    try {
      const body = new FormData()
      body.append('plan_key', plan.key)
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
        posthog.capture('renewal_request_submitted', {
          payment_method: 'upi_proof',
          membership_category: plan.category,
          duration_months: plan.months,
        })
        router.refresh()
        return null
      }
      return json?.error?.message ?? 'Something went wrong. Please try again.'
    } catch {
      return 'Could not reach the server. Check your connection and try again.'
    }
  }

  const rejected = latest?.status === 'rejected' && (
    <div className="rounded-3xl border border-amber-200 bg-amber-50 p-4" role="status">
      <p className="flex items-center gap-2 text-[15px] font-bold text-amber-700">
        <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
        Your last request was not approved
      </p>
      {latest.rejectReason && <p className="mt-1 break-words text-[15px] text-slate-600">{latest.rejectReason}</p>}
      {!options.online && <p className="mt-1 text-sm text-slate-500">You can start again below.</p>}
    </div>
  )

  return (
    <RenewStepper
      gymName={options.gymName}
      notice={rejected || undefined}
      categories={categories}
      category={category}
      plans={plans}
      plan={plan}
      onCategory={(c) => { setCategoryPick(c); setPlanKey(null) }}
      onPlan={setPlanKey}
      onPaid={(receipt) => {
        if (!plan) return
        posthog.capture('online_renewal_paid', {
          membership_category: plan.category,
          duration_months: plan.months,
          amount: plan.price,
        })
        setPaid({ receipt, plan })
      }}
      manualPay={!options.online && plan && upi ? (
        <>
          <UpiPayPanel upi={upi} amount={plan.price} note={`Renewal ${plan.name}`} />
          <section aria-labelledby="proof-title" className="mt-6">
            <h2 id="proof-title" className="text-[19px] font-bold leading-[25px] text-slate-900">Send your payment proof</h2>
            <ProofUpload onSubmit={submit} />
          </section>
        </>
      ) : undefined}
    />
  )
}
