'use client'

import { useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ChevronRight } from 'lucide-react'
import { easeSoft, stepMotion } from '@/lib/motion'
import { cn, formatCurrency } from '@/lib/utils'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import type { RenewalCategory, RenewalPlanOption } from '@/types/renewal'
import { focusRing as focus } from './UpiPayPanel'
import RazorpayPayButton, { type PaymentReceipt } from './RazorpayPayButton'
import { CheckoutBar, CheckoutBarSpacer, OrderSummary, SummaryRow } from './CheckoutParts'

type Step = 'category' | 'plan' | 'review'
const STEP_LABEL: Record<Step, string> = { category: 'Category', plan: 'Plan', review: 'Pay' }
const STEP_TITLE: Record<Step, string> = { category: 'What do you train for?', plan: 'Choose a plan', review: 'Check and pay' }

export const durationLabel = (m: number) => (m === 1 ? '1 month' : `${m} months`)

/**
 * Renewal as a checkout stepper, one page per step: category (skipped when the gym has one), plan,
 * then paying: the order summary with the Razorpay pay bar, or `manualPay` for a gym without online payment. Tapping a card moves on; finished steps in
 * the header, and the top bar's back arrow, go back. It draws its own top bar and header panel, so the page h1 names the step. The choice itself lives in RenewClient (it is saved as a
 * draft so a reload while in a UPI app lands back on the review step).
 */
export default function RenewStepper({
  categories,
  category,
  plans,
  plan,
  currentKey,
  newEndDate,
  onCategory,
  onPlan,
  onPaid,
  gymName,
  notice,
  manualPay,
}: {
  gymName: string
  /** Shown above the current step, e.g. why the last request was rejected. */
  notice?: React.ReactNode
  /** UPI QR and proof upload. When set, it is the last step instead of Razorpay. */
  manualPay?: React.ReactNode
  categories: { key: RenewalCategory; label: string }[]
  category: RenewalCategory | null
  /** Plans of the chosen category. */
  plans: RenewalPlanOption[]
  plan: RenewalPlanOption | null
  /** The plan the member is on, if it can be told. */
  currentKey: string | null
  /** Where the chosen plan would end, if it can be told. */
  newEndDate: string | null
  onCategory: (c: RenewalCategory) => void
  onPlan: (key: string) => void
  onPaid: (receipt: PaymentReceipt) => void
}) {
  const steps: Step[] = categories.length > 1 ? ['category', 'plan', 'review'] : ['plan', 'review']
  const initial: Step = plan ? 'review' : category ? 'plan' : steps[0]
  const [step, setStep] = useState<Step>(initial)
  const reduce = useReducedMotion()

  // A plan restored from the saved draft after the first render (back from a UPI app): go to review.
  const [prevPlanKey, setPrevPlanKey] = useState(plan?.key ?? null)
  if ((plan?.key ?? null) !== prevPlanKey) {
    setPrevPlanKey(plan?.key ?? null)
    if (plan) setStep('review')
  }
  // Category changed and its plans no longer contain the plan: the review step would have nothing.
  const current: Step = step === 'review' && !plan ? 'plan' : step === 'plan' && !category ? steps[0] : step
  const index = steps.indexOf(current)

  // Every step starts at its top. Only for taps: a restored draft must not undo the scroll to the proof upload.
  const go = (s: Step) => {
    setStep(s)
    window.scrollTo(0, 0)
  }
  const goBack = () => go(steps[Math.max(0, index - 1)])

  const categoryLabel = categories.find((c) => c.key === category)?.label
  const review = current === 'review' && !!plan
  const payOnline = review && !manualPay

  return (
    <>
      {/* The bar's back arrow steps back through the checkout; on the first step it leaves it. `contents`
          keeps the wrapper out of layout, so the bar stays sticky. */}
      <div
        className="contents"
        onClickCapture={
          index > 0
            ? (e) => {
                if (!(e.target as Element).closest('a')) return
                e.preventDefault()
                e.stopPropagation()
                goBack()
              }
            : undefined
        }
      >
        <MemberTopBar variant="sub" title="Renew membership" backHref="/m/membership" backLabel={index > 0 ? 'Back to the previous step' : undefined} />
      </div>

      <MemberHero>
        {/* Progress: one bar per step; finished steps are tappable to go back. */}
        <nav aria-label="Checkout steps">
          <ol className="flex gap-2">
            {steps.map((s, i) => {
              const done = i < index
              const active = i === index
              return (
                <li key={s} className="min-w-0 flex-1">
                  <button
                    type="button"
                    disabled={!done}
                    onClick={() => go(s)}
                    aria-current={active ? 'step' : undefined}
                    className="flex min-h-[44px] w-full flex-col text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default"
                  >
                    <span aria-hidden="true" className="mb-[9px] block h-[5px] overflow-hidden bg-hero-track">
                      <motion.span
                        className="block h-full bg-hero-silver"
                        initial={false}
                        animate={{ width: done || active ? '100%' : '0%' }}
                        transition={{ duration: 0.45, ease: easeSoft }}
                      />
                    </span>
                    <span className={cn('text-[15px] leading-5', active || done ? 'font-bold text-white' : 'text-hero-muted')}>
                      {i + 1}. {STEP_LABEL[s]}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>

        <div key={current} className="mt-2 animate-soft-fade [@media(max-height:500px)]:mt-0">
          <HeroTitle>{STEP_TITLE[current]}</HeroTitle>
        </div>
      </MemberHero>

      <MemberBody>
        {notice}
        {/* A plain wrapper takes the page entrance once, so CSS never fights the step motion. */}
        <div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={current}
              {...stepMotion(reduce)}
            >
              {current === 'category' && (
                <div role="radiogroup" aria-label="Category" className="space-y-[18px]">
                  {categories.map((c) => (
                    <OptionCard
                      key={c.key}
                      selected={category === c.key}
                      highlighted={category === c.key}
                      onSelect={() => { onCategory(c.key); go('plan') }}
                      title={c.label}
                    />
                  ))}
                </div>
              )}

              {current === 'plan' && (
                <>
                  <p className="mb-[18px] text-base text-slate-500">
                    {categories.length > 1 ? `${categoryLabel}. ` : ''}Tap a plan to continue.
                  </p>
                  <div role="radiogroup" aria-label="Plan" className="grid gap-[18px] md:grid-cols-2">
                    {plans.map((p) => (
                      <OptionCard
                        key={p.key}
                        selected={plan?.key === p.key}
                        // The member's own pick once there is one, else the plan they are on.
                        highlighted={(plan?.key ?? currentKey) === p.key}
                        onSelect={() => { onPlan(p.key); go('review') }}
                        title={p.name}
                        subtitle={p.key === currentKey ? `${durationLabel(p.months)}, your plan now` : durationLabel(p.months)}
                        price={formatCurrency(p.price)}
                      />
                    ))}
                  </div>
                </>
              )}

              {review && (
                <OrderSummary>
                  {categories.length > 1 && <SummaryRow label="Category" value={categoryLabel ?? ''} />}
                  <SummaryRow label="Plan" value={plan.name} />
                  <SummaryRow label="Duration" value={durationLabel(plan.months)} />
                  {newEndDate && <SummaryRow label="New end date" value={newEndDate} />}
                  <SummaryRow label="Gym" value={gymName} />
                  {/* With Razorpay the total sits in the pay bar instead. */}
                  {manualPay && <SummaryRow label="Total" value={formatCurrency(plan.price)} strong />}
                </OrderSummary>
              )}

              {current === 'review' && manualPay && (
                <div className="mt-[18px] border-t border-surface-border pt-[18px]">{manualPay}</div>
              )}

              {payOnline && (
                <CheckoutBar total={plan.price}>
                  <RazorpayPayButton
                    kind="renewal"
                    planKey={plan.key}
                    label={`Pay ${formatCurrency(plan.price)}`}
                    onDone={(_message, receipt) => onPaid(receipt)}
                  />
                </CheckoutBar>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
        {/* Outside the step, so the content ends where the rows do. */}
        {payOnline && <CheckoutBarSpacer />}
      </MemberBody>
    </>
  )
}

function OptionCard({ selected, highlighted, onSelect, title, subtitle, price }: {
  selected: boolean; highlighted: boolean; onSelect: () => void; title: string; subtitle?: string; price?: string
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'flex min-h-[76px] w-full items-center gap-3 rounded-2xl bg-surface-card px-4 py-3 text-left',
        highlighted ? 'border-2 border-emphasis' : 'border border-surface-border',
        focus,
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[19px] font-bold leading-[25px] text-slate-900">{title}</span>
        {subtitle && <span className="block text-[15px] leading-5 text-slate-500">{subtitle}</span>}
      </span>
      {price && <span className="shrink-0 text-xl font-bold text-slate-900 xs:text-2xl">{price}</span>}
      <ChevronRight aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-slate-900" />
    </button>
  )
}
