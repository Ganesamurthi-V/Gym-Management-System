'use client'

import { useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { easeSoft, stepMotion } from '@/lib/motion'
import { cn, formatCurrency } from '@/lib/utils'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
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
 * the header, and the Back button, go back. It draws its own header panel, so the page h1 names the step. The choice itself lives in RenewClient (it is saved as a
 * draft so a reload while in a UPI app lands back on the review step).
 */
export default function RenewStepper({
  categories,
  category,
  plans,
  plan,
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
  const paying = current === 'review' && manualPay ? plan : null
  const title = paying ? `Pay ${formatCurrency(paying.price)}` : STEP_TITLE[current]
  const hint = paying
    ? `${paying.name}, ${durationLabel(paying.months)}`
    : current === 'category' ? gymName : current === 'plan' ? categoryLabel : undefined
  const overlap = current === 'review' && !manualPay

  return (
    <>
      <MemberHero overlap={overlap} className={overlap ? undefined : 'pb-[30px] [@media(max-height:500px)]:pb-4'}>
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
                    className="flex min-h-[44px] w-full flex-col pt-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default"
                  >
                    <span aria-hidden="true" className="mb-2 block h-[5px] overflow-hidden rounded-full bg-hero-track">
                      <motion.span
                        className="block h-full rounded-full bg-hero-silver"
                        initial={false}
                        animate={{ width: done || active ? '100%' : '0%' }}
                        transition={{ duration: 0.45, ease: easeSoft }}
                      />
                    </span>
                    <span className={cn('text-sm font-semibold leading-[18px]', active || done ? 'text-white' : 'text-hero-muted')}>
                      {STEP_LABEL[s]}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>

        <div className="mt-3 flex items-start gap-1.5 [@media(max-height:500px)]:mt-1">
          {index > 0 && (
            <button
              type="button"
              onClick={goBack}
              aria-label="Back to the previous step"
              className="-ml-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <ChevronLeft aria-hidden="true" className="h-6 w-6" strokeWidth={1.75} />
            </button>
          )}
          <div key={current} className="min-w-0 flex-1 animate-soft-fade pt-1">
            <HeroTitle>{title}</HeroTitle>
            {hint && <HeroText className="mt-0.5 break-words">{hint}</HeroText>}
          </div>
        </div>
      </MemberHero>

      <MemberBody overlap={overlap} className={overlap ? undefined : 'pt-[18px] [@media(max-height:500px)]:pt-3'}>
        {notice}
        {/* A plain wrapper takes the page entrance once, so CSS never fights the step motion. */}
        <div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={current}
              {...stepMotion(reduce)}
            >
              {current === 'category' && (
                <div role="radiogroup" aria-label="Category" className="space-y-3.5">
                  {categories.map((c) => (
                    <OptionCard
                      key={c.key}
                      selected={category === c.key}
                      onSelect={() => { onCategory(c.key); go('plan') }}
                      title={c.label}
                    />
                  ))}
                </div>
              )}

              {current === 'plan' && (
                <div role="radiogroup" aria-label="Plan" className="grid gap-3.5 md:grid-cols-2">
                  {plans.map((p) => (
                    <OptionCard
                      key={p.key}
                      selected={plan?.key === p.key}
                      onSelect={() => { onPlan(p.key); go('review') }}
                      title={p.name}
                      subtitle={durationLabel(p.months)}
                      price={formatCurrency(p.price)}
                    />
                  ))}
                </div>
              )}

              {current === 'review' && manualPay}

              {overlap && plan && (
                <>
                  <OrderSummary className={notice ? 'tile' : 'tile-float'}>
                    {categories.length > 1 && <SummaryRow label="Category" value={categoryLabel ?? ''} />}
                    <SummaryRow label="Plan" value={plan.name} />
                    <SummaryRow label="Duration" value={durationLabel(plan.months)} />
                    <SummaryRow label="Gym" value={gymName} />
                  </OrderSummary>
                  <CheckoutBar total={plan.price}>
                    <RazorpayPayButton
                      kind="renewal"
                      planKey={plan.key}
                      label={`Pay ${formatCurrency(plan.price)}`}
                      onDone={(_message, receipt) => onPaid(receipt)}
                    />
                  </CheckoutBar>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
        {/* Outside the step, so the content ends where the cards do. */}
        {overlap && plan && <CheckoutBarSpacer />}
      </MemberBody>
    </>
  )
}

function OptionCard({ selected, onSelect, title, subtitle, price }: {
  selected: boolean; onSelect: () => void; title: string; subtitle?: string; price?: string
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'flex min-h-[76px] w-full items-center gap-3 rounded-3xl bg-surface-card px-[18px] py-3.5 text-left',
        selected ? 'border-2 border-emphasis' : 'border border-surface-border',
        focus,
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block break-words text-lg font-bold leading-[25px] text-slate-900">{title}</span>
        {subtitle && <span className="block text-[15px] leading-5 text-slate-500">{subtitle}</span>}
      </span>
      {price && <span className="shrink-0 text-xl font-semibold text-slate-900">{price}</span>}
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-600" />
    </button>
  )
}
