'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarDays, Check, Dumbbell, Flame, HeartPulse, TrendingUp, type LucideIcon } from 'lucide-react'
import { GymFlowAPIError } from '@/lib/api/client'
import { shortDate } from '@/lib/progress/chart'
import { BMI_WARNING_TEXT, TARGET_MAX_DAYS, addDaysIso, buildPlan, planMessage, verdictTone } from '@/lib/progress/plan'
import type { Tone } from '@/lib/progress/report'
import { cn } from '@/lib/utils'
import type { BodyGoal } from '@/types/progress'

export const GOALS: { value: BodyGoal; label: string; icon: LucideIcon; about: string }[] = [
  { value: 'lose_fat', label: 'Lose fat', icon: Flame, about: 'Burn fat and feel lighter' },
  { value: 'build_muscle', label: 'Build muscle', icon: Dumbbell, about: 'Get stronger and add size' },
  { value: 'gain_weight', label: 'Gain weight', icon: TrendingUp, about: 'Put on healthy weight' },
  { value: 'stay_fit', label: 'Stay fit', icon: HeartPulse, about: 'Keep your body active' },
]

export const TAPE = [
  { key: 'waist_cm', label: 'Waist', help: 'At the navel, relaxed, after breathing out' },
  { key: 'hips_cm', label: 'Hips', help: 'Around the widest part of the hips' },
  { key: 'chest_cm', label: 'Chest', help: 'Around the fullest part, under the arms' },
  { key: 'arm_cm', label: 'Upper arm', help: 'Midway between shoulder and elbow, relaxed' },
  { key: 'thigh_cm', label: 'Thigh', help: 'Around the upper thigh, just below the hip crease' },
] as const

export type TapeKey = (typeof TAPE)[number]['key']
export type Tape = Record<TapeKey, string>
export const EMPTY_TAPE: Tape = { waist_cm: '', hips_cm: '', chest_cm: '', arm_cm: '', thigh_cm: '' }

export const TONE_CLASS: Record<Tone, string> = {
  good: 'text-emerald-600',
  bad: 'text-amber-600',
  neutral: 'text-slate-500',
}

/** Accepts a comma as the decimal separator; NaN for an empty field. */
export function toNumber(v: string): number {
  return v.trim() === '' ? NaN : Number(v.trim().replace(',', '.'))
}

function yearAgo(today: string): string {
  return `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`
}

/** The entry's date: today until "Change" swaps the row for the phone's own date picker. */
export function DateRow({ date, today, onChange }: { date: string; today: string; onChange: (date: string) => void }) {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <input
        autoFocus type="date" aria-label="Date" value={date} min={yearAgo(today)} max={today}
        onChange={(e) => onChange(e.target.value)} className="pill-field"
      />
    )
  }
  return (
    <button
      type="button" onClick={() => setEditing(true)}
      className="flex min-h-[56px] w-full items-center gap-3 rounded-[18px] border border-surface-border bg-surface-secondary px-4 text-left text-[17px] font-semibold text-slate-900"
    >
      <CalendarDays aria-hidden="true" className="h-[22px] w-[22px] shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 flex-1">Today, {shortDate(today)}</span>
      <span className="text-[15px] text-slate-500">Change</span>
    </button>
  )
}

/** Only the tape fields the member filled in, as numbers. */
export function tapeBody(t: Tape): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(t)) if (v.trim() !== '') out[k] = Number(v)
  return out
}

export function errText(err: unknown, fallback: string): string {
  // UNKNOWN is a reply with no message of ours in it ("HTTP 502"); do not show that to a member.
  return err instanceof GymFlowAPIError && err.code !== 'UNKNOWN' ? err.message : fallback
}

export function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[15px] font-semibold leading-5 text-slate-900">{label}</span>
      {children}
      {help && <span className="mt-1.5 block text-sm leading-[19px] text-slate-500">{help}</span>}
    </label>
  )
}

/** A field with its unit written inside it, on the right. */
export function Unit({ unit, children }: { unit: string; children: React.ReactNode }) {
  return (
    <span className="relative block">
      {children}
      <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-base text-slate-500">{unit}</span>
    </span>
  )
}

export const numberInput = 'pill-field pr-14'

/** `large` is the first-time setup's full-width rows; the edit sheet keeps the compact pills. */
export function GoalPicker({ value, onChange, large }: { value: BodyGoal | null; onChange: (g: BodyGoal) => void; large?: boolean }) {
  if (large) {
    return (
      <div role="radiogroup" aria-label="Goal" className="space-y-3">
        {GOALS.map(({ value: goal, label, icon: Icon, about }) => {
          const selected = value === goal
          return (
            <button
              key={goal} type="button" role="radio" aria-checked={selected} onClick={() => onChange(goal)}
              className={cn(
                'flex min-h-[80px] w-full items-center gap-3.5 rounded-3xl border bg-surface-card py-3 pl-3.5 pr-[18px] text-left transition active:scale-[0.98]',
                selected ? 'border-emphasis ring-1 ring-emphasis' : 'border-surface-border',
              )}
            >
              <span
                className={cn(
                  'flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full transition-colors',
                  selected ? 'bg-emphasis text-emphasis-fg' : 'bg-slate-100 text-slate-900',
                )}
              >
                <Icon aria-hidden="true" className="h-6 w-6" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-bold leading-6 text-slate-900">{label}</span>
                <span className="block text-[15px] leading-5 text-slate-500">{about}</span>
              </span>
              <Check aria-hidden="true" className={cn('h-5 w-5 shrink-0 text-slate-900 transition-opacity', !selected && 'opacity-0')} />
            </button>
          )
        })}
      </div>
    )
  }
  return (
    <div role="radiogroup" aria-label="Goal" className="grid grid-cols-2 gap-2">
      {GOALS.map((g) => (
        <button
          key={g.value} type="button" role="radio" aria-checked={value === g.value}
          onClick={() => onChange(g.value)}
          className={cn(
            'min-h-[48px] rounded-full border px-3 text-base',
            value === g.value
              ? 'border-emphasis bg-emphasis font-bold text-emphasis-fg'
              : 'border-surface-border bg-surface-card font-semibold text-slate-900',
          )}
        >
          {g.label}
        </button>
      ))}
    </div>
  )
}

const VERDICT_CLASS = { warn: 'text-amber-600', good: 'text-emerald-600', neutral: 'text-slate-500' } as const

export interface PlanBasis { heightCm: number; startWeightKg: number; startDate: string; currentWeightKg: number }

const TARGET_MIN_DAYS = 7
const DAY_CHIPS = [30, 60, 90, 180]

/** The typed day count as an integer within range, else null. */
function parseDays(days: string): number | null {
  const n = Number(days)
  return days.trim() !== '' && Number.isInteger(n) && n >= TARGET_MIN_DAYS && n <= TARGET_MAX_DAYS ? n : null
}

/** Target weight and days to reach it, with a live one-line plan check. Hidden for "Stay fit" (no pace to check). */
export function TargetFields(props: {
  goal: BodyGoal | null; today: string; basis: PlanBasis; editing?: boolean; passed?: boolean
  weight: string; days: string; onWeight: (v: string) => void; onDays: (v: string) => void
}) {
  const { goal, today, basis, weight, days, onWeight, onDays, editing, passed } = props
  if (!goal || goal === 'stay_fit') return null
  const tw = Number(weight)
  const n = parseDays(days)
  const ready = weight.trim() !== '' && tw > 0 && n != null && basis.startWeightKg > 0 && basis.currentWeightKg > 0
  const plan = ready ? buildPlan({ goal, ...basis, targetWeightKg: tw, targetDate: addDaysIso(today, n) }, today) : null
  return (
    <div className="space-y-4">
      <Field label="Target weight">
        <Unit unit="kg">
          <input
            type="number" inputMode="decimal" step="0.1" min="20" max="300"
            value={weight} onChange={(e) => onWeight(e.target.value)} className={numberInput}
          />
        </Unit>
      </Field>
      <Field
        label={editing ? 'Days left to reach it' : 'Days to reach your goal'}
        help={passed && days === '' ? 'Your target date has passed. Set new days.' : `${TARGET_MIN_DAYS} to ${TARGET_MAX_DAYS} days`}
      >
        <Unit unit="days">
          <input
            type="number" inputMode="numeric" step="1" min={TARGET_MIN_DAYS} max={TARGET_MAX_DAYS}
            value={days} onChange={(e) => onDays(e.target.value)} className={cn(numberInput, 'pr-16')}
          />
        </Unit>
      </Field>
      <div className="flex flex-wrap gap-2">
        {DAY_CHIPS.map((d) => (
          <button
            key={d} type="button" onClick={() => onDays(String(d))}
            className={cn(
              'min-h-[44px] rounded-full border px-4 text-[15px] font-semibold',
              days === String(d) ? 'border-emphasis bg-emphasis text-emphasis-fg' : 'border-surface-border bg-surface-card text-slate-700',
            )}
          >
            {d} days
          </button>
        ))}
      </div>
      <PlanNote
        message={plan ? planMessage(plan, goal) : ''}
        tone={plan ? VERDICT_CLASS[verdictTone(plan.verdict)] : ''}
        warning={plan?.bmiWarning ?? false}
      />
    </div>
  )
}

/** The live plan check. Waits for a pause in typing, so half-typed numbers do not flash, then cross-fades. */
function PlanNote({ message, tone, warning }: { message: string; tone: string; warning: boolean }) {
  const [shown, setShown] = useState({ message, tone, warning })
  useEffect(() => {
    const id = setTimeout(() => setShown({ message, tone, warning }), 350)
    return () => clearTimeout(id)
  }, [message, tone, warning])

  return (
    // Two lines are reserved so the buttons below do not jump when the message appears.
    <div aria-live="polite" className="min-h-[2.5rem]">
      <AnimatePresence mode="wait" initial={false}>
        {shown.message && (
          <motion.p
            key={shown.message}
            initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className={cn('text-[15px] font-semibold leading-[21px]', shown.tone)}
          >
            {shown.message}
            {shown.warning && <span className="mt-1 block text-amber-600">{BMI_WARNING_TEXT}</span>}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Both target fields or neither; returns the request fields, or an error text. */
export function targetBody(goal: BodyGoal, weight: string, days: string, today: string): { fields: Record<string, unknown> } | { error: string } {
  if (goal === 'stay_fit' || (weight.trim() === '' && days.trim() === '')) return { fields: {} }
  if (weight.trim() === '' || days.trim() === '') return { error: 'Enter both a target weight and the days to reach it, or leave both empty.' }
  const n = parseDays(days)
  if (n == null) return { error: `Days must be a whole number from ${TARGET_MIN_DAYS} to ${TARGET_MAX_DAYS}.` }
  return { fields: { target_weight_kg: Number(weight), target_date: addDaysIso(today, n) } }
}
