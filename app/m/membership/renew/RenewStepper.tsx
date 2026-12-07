'use client'

import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn, formatCurrency } from '@/lib/utils'
import type { RenewalCategory, RenewalPlanOption } from '@/types/renewal'
import { focusRing as focus } from './UpiPayPanel'
import RazorpayPayButton, { type PaymentReceipt } from './RazorpayPayButton'
import { CheckoutBar, CheckoutBarSpacer, OrderSummary, SummaryRow } from './CheckoutParts'

type Step = 'category' | 'plan' | 'review'
const STEP_LABEL: Record<Step, string> = { category: 'Category', plan: 'Plan', review: 'Review & pay' }

export const durationLabel = (m: number) => (m === 1 ? '1 month' : `${m} months`)

/**
 * Online renewal as a checkout stepper, one card per step: category (skipped when the gym has one),
 * plan, then the order summary with the Razorpay pay bar. Tapping a card moves on; finished steps in
 * the header, and the Back button, go back. The choice itself lives in RenewClient (it is saved as a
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
}: {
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

  // A plan restored from the saved draft after the first render (back from a UPI app): go to review.
  const [prevPlanKey, setPrevPlanKey] = useState(plan?.key ?? null)
  if ((plan?.key ?? null) !== prevPlanKey) {
    setPrevPlanKey(plan?.key ?? null)
    if (plan) setStep('review')
  }
  // Category changed and its plans no longer contain the plan: the review step would have nothing.
  const current: Step = step === 'review' && !plan ? 'plan' : step === 'plan' && !category ? steps[0] : step
  const index = steps.indexOf(current)

  const goBack = () => setStep(steps[Math.max(0, index - 1)])

  return (
    <div className="space-y-5">
      {/* Progress: numbered dots joined by a line; finished steps are tappable to go back. */}
      <nav aria-label="Checkout steps">
        <ol className="flex items-center">
          {steps.map((s, i) => {
            const done = i < index
            const active = i === index
            return (
              <li key={s} className={cn('flex items-center', i < steps.length - 1 && 'flex-1')}>
                <button
                  type="button"
                  disabled={!done}
                  onClick={() => setStep(s)}
                  aria-current={active ? 'step' : undefined}
                  className={cn('flex flex-col items-center gap-1 rounded-xl px-1 disabled:cursor-default', focus)}
                >
                  <span
                    className={cn(
                      'flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold transition-colors',
                      done && 'bg-brand-500 text-white',
                      active && 'bg-brand-500 text-white ring-4 ring-brand-100',
                      !done && !active && 'bg-slate-100 text-slate-400',
                    )}
                  >
                    {done ? <Check aria-hidden="true" className="h-4 w-4" /> : i + 1}
                  </span>
                  <span className={cn('whitespace-nowrap text-[11px] font-semibold', active || done ? 'text-slate-900' : 'text-slate-400')}>
                    {STEP_LABEL[s]}
                  </span>
                </button>
                {i < steps.length - 1 && (
                  <span aria-hidden="true" className="mx-1 mb-5 h-0.5 flex-1 rounded-full bg-slate-100">
                    <motion.span
                      className="block h-full rounded-full bg-brand-500"
                      initial={false}
                      animate={{ width: done ? '100%' : '0%' }}
                      transition={{ duration: 0.3 }}
                    />
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      </nav>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={current}
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -24 }}
          transition={{ duration: 0.2 }}
        >
          {current === 'category' && (
            <StepCard title="Choose a category" hint="What you train for.">
              <div role="radiogroup" aria-label="Category" className="space-y-2">
                {categories.map((c) => (
                  <OptionCard
                    key={c.key}
                    selected={category === c.key}
                    onSelect={() => { onCategory(c.key); setStep('plan') }}
                    title={c.label}
                  />
                ))}
              </div>
            </StepCard>
          )}

          {current === 'plan' && (
            <StepCard title="Choose a plan" hint={categories.find((c) => c.key === category)?.label} onBack={index > 0 ? goBack : undefined}>
              <div role="radiogroup" aria-label="Plan" className="space-y-2">
                {plans.map((p) => (
                  <OptionCard
                    key={p.key}
                    selected={plan?.key === p.key}
                    onSelect={() => { onPlan(p.key); setStep('review') }}
                    title={p.name}
                    subtitle={durationLabel(p.months)}
                    price={formatCurrency(p.price)}
                  />
                ))}
              </div>
            </StepCard>
          )}

          {current === 'review' && plan && (
            <StepCard title="Review & pay" hint="Check your order before paying." onBack={goBack}>
              <OrderSummary>
                {categories.length > 1 && <SummaryRow label="Category" value={categories.find((c) => c.key === category)?.label ?? ''} />}
                <SummaryRow label="Plan" value={plan.name} />
                <SummaryRow label="Duration" value={durationLabel(plan.months)} />
              </OrderSummary>
              <CheckoutBar total={plan.price}>
                <RazorpayPayButton
                  kind="renewal"
                  planKey={plan.key}
                  label={`Pay ${formatCurrency(plan.price)}`}
                  onDone={(_message, receipt) => onPaid(receipt)}
                />
              </CheckoutBar>
            </StepCard>
          )}
        </motion.div>
      </AnimatePresence>
      {/* Outside the step card, so the card ends at its content. */}
      {current === 'review' && plan && <CheckoutBarSpacer />}
    </div>
  )
}

function StepCard({ title, hint, onBack, children }: { title: string; hint?: string; onBack?: () => void; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-surface-border bg-surface-card p-4 shadow-sm">
      <div className="mb-4 flex items-start gap-2">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to the previous step"
            className={cn('-ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100', focus)}
          >
            <ChevronLeft aria-hidden="true" className="h-5 w-5" />
          </button>
        )}
        <div className="min-w-0">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">{title}</h2>
          {hint && <p className="text-xs text-slate-500">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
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
        'flex min-h-[60px] w-full items-center gap-3 rounded-2xl border bg-surface p-4 text-left transition-colors',
        selected ? 'border-brand-500 ring-2 ring-brand-500' : 'border-surface-border hover:border-brand-300',
        focus,
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold text-slate-900">{title}</span>
        {subtitle && <span className="block text-xs text-slate-500">{subtitle}</span>}
      </span>
      {price && <span className="text-base font-bold tracking-tight text-slate-900">{price}</span>}
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
    </button>
  )
}
