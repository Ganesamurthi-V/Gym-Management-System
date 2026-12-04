'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { CheckCircle2, Clock, AlertCircle } from 'lucide-react'
import { spring } from '@/lib/motion'
import { cn, formatCurrency } from '@/lib/utils'
import type { RenewalCategory, RenewalPageData } from '@/types/renewal'
import UpiPayPanel, { focusRing as focus } from './UpiPayPanel'
import ProofUpload from './ProofUpload'
import { RENEW_DRAFT_KEY, loadDraft, saveDraft } from './paymentDraft'
import RazorpayPayButton from './RazorpayPayButton'

const APPROVED_VISIBLE_MS = 3 * 24 * 60 * 60 * 1000

const durationLabel = (m: number) => (m === 1 ? '1 month' : `${m} months`)
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

const CATEGORIES: { key: RenewalCategory; label: string }[] = [
  { key: 'strength', label: 'Strength' },
  { key: 'cardio', label: 'Cardio' },
  { key: 'both', label: 'Strength + Cardio' },
]

export default function RenewClient({ data }: { data: RenewalPageData }) {
  const router = useRouter()
  const { options, latest } = data

  const [categoryPick, setCategoryPick] = useState<RenewalCategory | null>(null)
  const [planKey, setPlanKey] = useState<string | null>(null)
  // Set once a Razorpay payment is applied or sent for review. Kept in client state because an online payment
  // creates no renewal request, so the refreshed server data alone would show the plan picker again.
  const [paidOnline, setPaidOnline] = useState<string | null>(null)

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
  if (paidOnline) {
    return (
      <section className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5" aria-live="polite">
        <p className="flex items-center gap-2 text-sm font-bold text-emerald-600">
          <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0" />
          {paidOnline}
        </p>
        <Link
          href="/m/membership"
          className={cn('mt-4 inline-flex min-h-[44px] items-center rounded-full bg-brand-500 px-5 text-sm font-bold text-white', focus)}
        >
          Back to membership
        </Link>
      </section>
    )
  }

  if (latest?.status === 'pending') {
    return (
      <section className="tile p-5" aria-live="polite">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <Clock aria-hidden="true" className="h-5 w-5" />
          </span>
          <h2 className="text-base font-bold text-slate-900">Waiting for your gym to confirm</h2>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-xs text-slate-500">Plan</dt><dd className="font-semibold text-slate-800">{latest.planName}</dd></div>
          <div><dt className="text-xs text-slate-500">Amount</dt><dd className="font-semibold text-slate-800">{formatCurrency(latest.amount)}</dd></div>
          <div><dt className="text-xs text-slate-500">Submitted</dt><dd className="font-semibold text-slate-800">{fmtDate(latest.createdAt)}</dd></div>
        </dl>
        <p className="mt-4 text-xs text-slate-500">You&apos;ll get a WhatsApp confirmation when it&apos;s approved.</p>
      </section>
    )
  }

  if (
    latest?.status === 'approved' &&
    latest.reviewedAt &&
    Date.now() - new Date(latest.reviewedAt).getTime() < APPROVED_VISIBLE_MS
  ) {
    return (
      <section className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5" aria-live="polite">
        <p className="flex items-center gap-2 text-sm font-bold text-emerald-600">
          <CheckCircle2 aria-hidden="true" className="h-5 w-5" />
          Your membership was renewed.
        </p>
        <Link
          href="/m/membership"
          className={cn('mt-4 inline-flex min-h-[44px] items-center rounded-full bg-brand-500 px-5 text-sm font-bold text-white', focus)}
        >
          Back to membership
        </Link>
      </section>
    )
  }

  // Online payment alone is enough to renew in the app; without it the UPI QR is required, as before.
  if (options.plans.length === 0 || (!upi && !options.online)) {
    return (
      <section className="tile p-5">
        <p className="text-sm font-bold text-slate-900">Online renewal isn&apos;t available</p>
        <p className="mt-1 text-sm text-slate-500">
          Your gym hasn&apos;t set up online renewal yet. Please renew at the front desk.
        </p>
      </section>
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
        router.refresh()
        return null
      }
      return json?.error?.message ?? 'Something went wrong. Please try again.'
    } catch {
      return 'Could not reach the server. Check your connection and try again.'
    }
  }

  const stepTitle = 'text-base font-bold text-slate-900'
  const showCategories = categories.length > 1
  const planStep = showCategories ? 2 : 1
  const cardLabel =
    'tile flex min-h-[56px] cursor-pointer items-center gap-3 p-4 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-500'

  return (
    <div className="space-y-6">
      {latest?.status === 'rejected' && (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-4" role="status">
          <p className="flex items-center gap-2 text-sm font-bold text-amber-600">
            <AlertCircle aria-hidden="true" className="h-4 w-4" />
            Your last request was not approved
          </p>
          {latest.rejectReason && <p className="mt-1 text-sm text-slate-600">{latest.rejectReason}</p>}
          <p className="mt-1 text-xs text-slate-500">You can start again below.</p>
        </div>
      )}

      {showCategories && (
        <fieldset>
          <legend className={stepTitle}>1. Choose a category</legend>
          <div className="mt-3 space-y-2">
            {categories.map((c) => (
              <motion.label key={c.key} animate={{ scale: category === c.key ? 1.02 : 1 }} transition={spring} className={cn(cardLabel, category === c.key && 'border-brand-500 ring-2 ring-brand-500')}>
                <input
                  type="radio"
                  name="category"
                  value={c.key}
                  checked={category === c.key}
                  onChange={() => { setCategoryPick(c.key); setPlanKey(null) }}
                  className="h-4 w-4 accent-brand-500"
                />
                <span className="text-base font-bold text-slate-900">{c.label}</span>
              </motion.label>
            ))}
          </div>
        </fieldset>
      )}

      {category && (
        <fieldset>
          <legend className={stepTitle}>{planStep}. Choose a plan</legend>
          <div className="mt-3 space-y-2">
            {plans.map((p) => (
              <motion.label key={p.key} animate={{ scale: planKey === p.key ? 1.02 : 1 }} transition={spring} className={cn(cardLabel, planKey === p.key && 'border-brand-500 ring-2 ring-brand-500')}>
                <input
                  type="radio"
                  name="plan"
                  value={p.key}
                  checked={planKey === p.key}
                  onChange={() => setPlanKey(p.key)}
                  className="h-4 w-4 accent-brand-500"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-slate-900">{p.name}</span>
                  <span className="block text-xs text-slate-500">{durationLabel(p.months)}</span>
                </span>
                <span className="text-base font-bold tracking-tight text-slate-900">{formatCurrency(p.price)}</span>
              </motion.label>
            ))}
          </div>
        </fieldset>
      )}

      {plan && options.online && (
        <section aria-labelledby="pay-title">
          <h2 id="pay-title" className={stepTitle}>{planStep + 1}. Pay {formatCurrency(plan.price)}</h2>
          <div className="tile mt-3 flex items-center justify-between bg-brand-50 p-4">
            <div>
              <p className="text-xs text-slate-500">{plan.name} · {durationLabel(plan.months)}</p>
              <p className="text-xs font-bold uppercase tracking-widest text-brand-600">Amount to pay</p>
            </div>
            <p className="text-3xl font-bold tracking-tight text-slate-900">{formatCurrency(plan.price)}</p>
          </div>
          <div className="mt-3">
            <RazorpayPayButton
              kind="renewal"
              planKey={plan.key}
              label={`Pay ${formatCurrency(plan.price)} online`}
              onDone={setPaidOnline}
            />
            <p className="mt-2 text-center text-xs text-slate-500">UPI, card or net banking. Renews automatically.</p>
          </div>
          {upi && (
            <>
              <h3 className="mt-8 text-sm font-bold text-slate-700">Or pay by UPI and upload proof</h3>
              <UpiPayPanel upi={upi} amount={plan.price} note={`Renewal ${plan.name}`} />
            </>
          )}
        </section>
      )}

      {plan && options.online && upi && (
        <section aria-labelledby="proof-title">
          <h2 id="proof-title" className="text-sm font-bold text-slate-700">Upload proof of your UPI payment</h2>
          <ProofUpload onSubmit={submit} />
        </section>
      )}

      {plan && !options.online && upi && (
        <section aria-labelledby="pay-title">
          <h2 id="pay-title" className={stepTitle}>{planStep + 1}. Pay {formatCurrency(plan.price)}</h2>
          <div className="tile mt-3 flex items-center justify-between bg-brand-50 p-4">
            <div>
              <p className="text-xs text-slate-500">{plan.name} · {durationLabel(plan.months)}</p>
              <p className="text-xs font-bold uppercase tracking-widest text-brand-600">Amount to pay</p>
            </div>
            <p className="text-3xl font-bold tracking-tight text-slate-900">{formatCurrency(plan.price)}</p>
          </div>
          <UpiPayPanel upi={upi} amount={plan.price} note={`Renewal ${plan.name}`} />
        </section>
      )}

      {plan && !options.online && (
        <section aria-labelledby="proof-title">
          <h2 id="proof-title" className={stepTitle}>{planStep + 2}. Upload proof</h2>
          <ProofUpload onSubmit={submit} />
        </section>
      )}
    </div>
  )
}
