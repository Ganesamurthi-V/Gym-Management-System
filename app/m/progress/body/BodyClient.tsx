'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle, CalendarDays, Check, ChevronDown, ChevronLeft, Dumbbell, Flag, Flame, HeartPulse, Lightbulb, MoveVertical,
  Plus, Ruler, Scale, SlidersHorizontal, Target, Trash2, TrendingUp, Utensils, type LucideIcon,
} from 'lucide-react'
import { api } from '@/lib/api/client'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { isTempId, removeById, tempId } from '@/lib/optimistic/core'
import { optimisticErrorMessage } from '@/lib/optimistic/errors'
import { logFromBody, logProblem, profileFromBody, profileProblem, upsertLog, type BodyState } from './optimistic'
import { WeightChart } from '@/components/member/WeightChart'
import { dayNumber, fmtNum, longDate, mediumDate } from '@/lib/progress/chart'
import {
  BMI_WARNING_TEXT, NOT_MEDICAL_TEXT, TARGET_MAX_DAYS, addDaysIso, adviceFor, buildPlan, buildStructuredPlan, planMessage,
  verdictTone,
} from '@/lib/progress/plan'
import { bmi, bmiCategory, buildReport, measurementsDue, weighInDue, type Tone } from '@/lib/progress/report'
import { cn } from '@/lib/utils'
import { FadeIn, Sheet } from '@/components/ui/motion'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import type { BodyGoal, BodyLog, BodyProfile } from '@/types/progress'

const GOALS: { value: BodyGoal; label: string; icon: LucideIcon; about: string }[] = [
  { value: 'lose_fat', label: 'Lose fat', icon: Flame, about: 'Burn fat and feel lighter' },
  { value: 'build_muscle', label: 'Build muscle', icon: Dumbbell, about: 'Get stronger and add size' },
  { value: 'gain_weight', label: 'Gain weight', icon: TrendingUp, about: 'Put on healthy weight' },
  { value: 'stay_fit', label: 'Stay fit', icon: HeartPulse, about: 'Keep your body active' },
]

const TAPE = [
  { key: 'waist_cm', label: 'Waist', help: 'At the navel, relaxed, after breathing out' },
  { key: 'hips_cm', label: 'Hips', help: 'Around the widest part of the hips' },
  { key: 'chest_cm', label: 'Chest', help: 'Around the fullest part, under the arms' },
  { key: 'arm_cm', label: 'Upper arm', help: 'Midway between shoulder and elbow, relaxed' },
  { key: 'thigh_cm', label: 'Thigh', help: 'Around the upper thigh, just below the hip crease' },
] as const

type TapeKey = (typeof TAPE)[number]['key']
type Tape = Record<TapeKey, string>
const EMPTY_TAPE: Tape = { waist_cm: '', hips_cm: '', chest_cm: '', arm_cm: '', thigh_cm: '' }

const TONE_CLASS: Record<Tone, string> = {
  good: 'text-emerald-600',
  bad: 'text-amber-600',
  neutral: 'text-slate-500',
}

function yearAgo(today: string): string {
  return `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`
}

function measurementText(l: BodyLog): string {
  const parts: string[] = []
  if (l.waistCm != null) parts.push(`Waist ${fmtNum(l.waistCm)}`)
  if (l.chestCm != null) parts.push(`Chest ${fmtNum(l.chestCm)}`)
  if (l.hipsCm != null) parts.push(`Hips ${fmtNum(l.hipsCm)}`)
  if (l.armCm != null) parts.push(`Arm ${fmtNum(l.armCm)}`)
  if (l.thighCm != null) parts.push(`Thigh ${fmtNum(l.thighCm)}`)
  return parts.length ? `${parts.join(' · ')} cm` : ''
}

/** Only the tape fields the member filled in, as numbers. */
function tapeBody(t: Tape): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(t)) if (v.trim() !== '') out[k] = Number(v)
  return out
}

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      {children}
      {help && <span className="mt-0.5 block text-xs text-slate-400">{help}</span>}
    </label>
  )
}

const numberInput = 'input-field mt-1 min-h-[44px] w-full rounded-2xl bg-surface-secondary'

function TapeFields({ value, onChange }: { value: Tape; onChange: (key: TapeKey, v: string) => void }) {
  return (
    <div className="space-y-3">
      {TAPE.map(({ key, label, help }) => (
        <Field key={key} label={`${label} (cm)`} help={help}>
          <input
            type="number" inputMode="decimal" step="0.1" min="10" max="250"
            value={value[key]} onChange={(e) => onChange(key, e.target.value)}
            className={numberInput}
          />
        </Field>
      ))}
    </div>
  )
}

/** `large` is the first-time setup's full-width rows; the edit sheet keeps the compact pills. */
function GoalPicker({ value, onChange, large }: { value: BodyGoal | null; onChange: (g: BodyGoal) => void; large?: boolean }) {
  if (large) {
    return (
      <div role="radiogroup" aria-label="Goal" className="space-y-3">
        {GOALS.map(({ value: goal, label, icon: Icon, about }) => {
          const selected = value === goal
          return (
            <button
              key={goal} type="button" role="radio" aria-checked={selected} onClick={() => onChange(goal)}
              className={cn(
                'flex min-h-[72px] w-full items-center gap-3 rounded-3xl border p-3 text-left transition active:scale-[0.98]',
                selected ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-surface-border bg-surface-secondary',
              )}
            >
              <span
                className={cn(
                  'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition-colors',
                  selected ? 'bg-brand-500 text-white' : 'bg-surface-card text-brand-600',
                )}
              >
                <Icon aria-hidden="true" className="h-6 w-6" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold text-slate-900">{label}</span>
                <span className="block text-xs text-slate-500">{about}</span>
              </span>
              <Check aria-hidden="true" className={cn('h-5 w-5 shrink-0 text-brand-600 transition-opacity', !selected && 'opacity-0')} />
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
            'min-h-[44px] rounded-full border px-3 text-sm font-semibold',
            value === g.value
              ? 'border-brand-500 bg-brand-50 text-brand-700'
              : 'border-surface-border bg-surface-card text-slate-600',
          )}
        >
          {g.label}
        </button>
      ))}
    </div>
  )
}

const VERDICT_CLASS = { warn: 'text-amber-600', good: 'text-emerald-600', neutral: 'text-slate-500' } as const

interface PlanBasis { heightCm: number; startWeightKg: number; startDate: string; currentWeightKg: number }

const TARGET_MIN_DAYS = 7
const DAY_CHIPS = [30, 60, 90, 180]

/** The typed day count as an integer within range, else null. */
function parseDays(days: string): number | null {
  const n = Number(days)
  return days.trim() !== '' && Number.isInteger(n) && n >= TARGET_MIN_DAYS && n <= TARGET_MAX_DAYS ? n : null
}

/** Target weight and days to reach it, with a live one-line plan check. Hidden for "Stay fit" (no pace to check). */
function TargetFields(props: {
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
    <div className="space-y-3">
      <Field label="Target weight (kg)">
        <input
          type="number" inputMode="decimal" step="0.1" min="20" max="300"
          value={weight} onChange={(e) => onWeight(e.target.value)} className={numberInput}
        />
      </Field>
      <Field
        label={editing ? 'Days left to reach your goal' : 'Days to reach your goal'}
        help={passed && days === '' ? 'Your target date has passed. Set new days.' : `${TARGET_MIN_DAYS} to ${TARGET_MAX_DAYS} days`}
      >
        <input
          type="number" inputMode="numeric" step="1" min={TARGET_MIN_DAYS} max={TARGET_MAX_DAYS}
          value={days} onChange={(e) => onDays(e.target.value)} className={numberInput}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        {DAY_CHIPS.map((d) => (
          <button
            key={d} type="button" onClick={() => onDays(String(d))}
            className={cn(
              'min-h-[44px] rounded-full border px-4 text-sm font-semibold',
              days === String(d) ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-surface-border bg-surface-card text-slate-600',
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
            className={cn('text-sm font-semibold', shown.tone)}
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
function targetBody(goal: BodyGoal, weight: string, days: string, today: string): { fields: Record<string, unknown> } | { error: string } {
  if (goal === 'stay_fit' || (weight.trim() === '' && days.trim() === '')) return { fields: {} }
  if (weight.trim() === '' || days.trim() === '') return { error: 'Enter both a target weight and the days to reach it, or leave both empty.' }
  const n = parseDays(days)
  if (n == null) return { error: `Days must be a whole number from ${TARGET_MIN_DAYS} to ${TARGET_MAX_DAYS}.` }
  return { fields: { target_weight_kg: Number(weight), target_date: addDaysIso(today, n) } }
}

type BaselineStep = 'height' | 'goal' | 'weight' | 'target' | TapeKey

/** One question per screen. "Stay fit" has no target to ask about. */
function baselineSteps(goal: BodyGoal | null): BaselineStep[] {
  return ['height', 'goal', 'weight', ...(goal === 'stay_fit' ? [] : ['target' as const]), ...TAPE.map((t) => t.key)]
}

const STEP_TITLE = {
  height: 'How tall are you?',
  goal: 'What is your goal?',
  weight: 'What do you weigh today?',
  target: 'Set a target',
} as const

const STEP_ICON = { height: MoveVertical, goal: Target, weight: Scale, target: Flag } as const

const bigInput = cn(numberInput, 'h-16 text-center text-3xl font-black')

/** The large ringed icon that anchors each setup screen. Compact where the screen has a lot to fit. */
function SetupArt({ icon: Icon, compact }: { icon: LucideIcon; compact?: boolean }) {
  return (
    <div aria-hidden="true" className={cn('mx-auto flex items-center justify-center rounded-full bg-brand-50/60', compact ? 'h-24 w-24' : 'h-44 w-44')}>
      <div className={cn('flex items-center justify-center rounded-full bg-brand-50', compact ? 'h-[4.5rem] w-[4.5rem]' : 'h-32 w-32')}>
        <div className={cn('flex items-center justify-center rounded-full bg-brand-500 text-white', compact ? 'h-12 w-12' : 'h-20 w-20')}>
          <Icon className={compact ? 'h-6 w-6' : 'h-10 w-10'} />
        </div>
      </div>
    </div>
  )
}

const outside = (v: string, min: number, max: number) => v.trim() === '' || !(Number(v) >= min && Number(v) <= max)

interface BaselineDraft {
  height: string; goal: BodyGoal | null; weight: string; targetWeight: string; targetDays: string; tape: Tape
  index: number; error: string | null
}

/** First-time setup: a Start button, then one question at a time, saved once as the baseline. */
function Baseline({ profile, today, draft, onSave }: {
  profile: BodyProfile | null; today: string; draft: BaselineDraft | null; onSave: (d: BaselineDraft) => void
}) {
  const [height, setHeight] = useState(draft?.height ?? (profile ? String(profile.heightCm) : ''))
  const [goal, setGoal] = useState<BodyGoal | null>(draft?.goal ?? profile?.goal ?? null)
  const [weight, setWeight] = useState(draft?.weight ?? '')
  const [targetWeight, setTargetWeight] = useState(draft?.targetWeight ?? '')
  const [targetDays, setTargetDays] = useState(draft?.targetDays ?? '')
  const [tape, setTape] = useState<Tape>(draft?.tape ?? EMPTY_TAPE)
  const [index, setIndex] = useState<number | null>(draft?.index ?? null)
  const [error, setError] = useState<string | null>(draft?.error ?? null)

  if (index == null) {
    return (
      <section className="flex flex-1 flex-col text-center">
        <div className="flex flex-1 flex-col items-center justify-center gap-6">
          <SetupArt icon={Dumbbell} />
          <div>
            <h2 className="text-2xl font-black tracking-tight text-slate-900">Track your progress</h2>
            <p className="mt-2 text-sm text-slate-500">Answer a few quick questions to save your starting point.</p>
          </div>
        </div>
        <button type="button" onClick={() => setIndex(0)} className="btn-primary min-h-[52px] w-full rounded-full text-base">
          Start
        </button>
      </section>
    )
  }

  const steps = baselineSteps(goal)
  const step = steps[index]
  const tapeStep = TAPE.find((t) => t.key === step)
  const isLast = index === steps.length - 1
  const empty = tapeStep
    ? tape[tapeStep.key].trim() === ''
    : step === 'target' && targetWeight.trim() === '' && targetDays.trim() === ''

  /** Checked per step so a mistake shows on the screen that caused it, not after the last question. */
  function stepError(): string | null {
    if (step === 'height') return outside(height, 100, 230) ? 'Enter a height from 100 to 230 cm.' : null
    if (step === 'goal') return goal ? null : 'Choose a goal.'
    if (step === 'weight') return outside(weight, 20, 300) ? 'Enter a weight from 20 to 300 kg.' : null
    if (empty) return null
    if (tapeStep) return outside(tape[tapeStep.key], 10, 250) ? 'Enter a value from 10 to 250 cm.' : null
    const target = targetBody(goal as BodyGoal, targetWeight, targetDays, today)
    if ('error' in target) return target.error
    return outside(targetWeight, 20, 300) ? 'Enter a target weight from 20 to 300 kg.' : null
  }

  function go(to: number | null) {
    setError(null)
    setIndex(to)
  }

  function save(tapeValues: Tape) {
    const target = targetBody(goal as BodyGoal, targetWeight, targetDays, today)
    if ('error' in target) {
      setError(target.error)
      return
    }
    setError(null)
    onSave({ height, goal, weight, targetWeight, targetDays, tape: tapeValues, index: index as number, error: null })
  }

  /** Tapping a goal is the answer, so it moves on by itself after a beat that lets the selection show. */
  function pickGoal(g: BodyGoal) {
    setGoal(g)
    setError(null)
    const from = index as number
    // Guarded so a double tap, or Back during the pause, does not move an extra step.
    setTimeout(() => setIndex((i) => (i === from ? from + 1 : i)), 250)
  }

  function next(e: React.FormEvent) {
    e.preventDefault()
    const problem = stepError()
    if (problem) setError(problem)
    else if (isLast) save(tape)
    else go((index as number) + 1)
  }

  return (
    <form onSubmit={next} className="flex flex-1 flex-col gap-4" noValidate>
      <div className="flex items-center gap-3">
        <button
          type="button" onClick={() => go(index === 0 ? null : index - 1)} aria-label="Back"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-slate-700"
        >
          <ChevronLeft aria-hidden="true" className="h-5 w-5" />
        </button>
        <div className="flex-1">
          <p className="text-xs font-semibold text-slate-500">Step {index + 1} of {steps.length}</p>
          <div
            role="progressbar" aria-label="Setup progress" aria-valuemin={1} aria-valuemax={steps.length}
            aria-valuenow={index + 1}
            className="mt-1 h-2 overflow-hidden rounded-full bg-surface-secondary"
          >
            <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
          </div>
        </div>
      </div>

      {/* Keyed so each step mounts fresh and autoFocus opens the keyboard again. */}
      <FadeIn key={step}>
        <div className="space-y-5">
          <SetupArt
            icon={tapeStep ? Ruler : STEP_ICON[step as keyof typeof STEP_ICON]}
            compact={step === 'goal' || step === 'target'}
          />
          <div className="text-center">
            <h2 className="text-2xl font-black tracking-tight text-slate-900">
              {tapeStep ? `${tapeStep.label} measurement` : STEP_TITLE[step as keyof typeof STEP_TITLE]}
            </h2>
            {step === 'weight' && <p className="mt-0.5 text-sm text-slate-500">Measure in the morning, same way each time.</p>}
            {step === 'target' && <p className="mt-0.5 text-sm text-slate-500">Optional. You can set it later.</p>}
            {tapeStep && <p className="mt-0.5 text-sm text-slate-500">Optional. {tapeStep.help}.</p>}
          </div>
          {step === 'height' && (
            <Field label="Height (cm)">
              <input
                autoFocus type="number" inputMode="decimal" step="0.1" min="100" max="230"
                value={height} onChange={(e) => setHeight(e.target.value)} className={bigInput}
              />
            </Field>
          )}
          {step === 'goal' && <GoalPicker large value={goal} onChange={pickGoal} />}
          {step === 'weight' && (
            <Field label="Weight (kg)">
              <input
                autoFocus type="number" inputMode="decimal" step="0.1" min="20" max="300"
                value={weight} onChange={(e) => setWeight(e.target.value)} className={bigInput}
              />
            </Field>
          )}
          {step === 'target' && (
            <TargetFields
              goal={goal} today={today}
              basis={{ heightCm: Number(height), startWeightKg: Number(weight), startDate: today, currentWeightKg: Number(weight) }}
              weight={targetWeight} days={targetDays} onWeight={setTargetWeight} onDays={setTargetDays}
            />
          )}
          {tapeStep && (
            <Field label={`${tapeStep.label} (cm)`}>
              <input
                autoFocus type="number" inputMode="decimal" step="0.1" min="10" max="250"
                value={tape[tapeStep.key]}
                onChange={(e) => setTape((t) => ({ ...t, [tapeStep.key]: e.target.value }))}
                className={bigInput}
              />
            </Field>
          )}
        </div>
      </FadeIn>

      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}

      {step !== 'goal' && (
        // A fixed, modest gap: pinning to the bottom left a large hole under the input on tall screens.
        <div className="mt-8 flex flex-col items-center gap-2">
          {/* w-56 is needed: .btn-primary is full width by default. */}
          <button type="submit" className="btn-primary min-h-[44px] w-56 rounded-full">
            {isLast ? 'Save' : empty ? 'Skip' : 'Next'}
          </button>
          {tapeStep && !isLast && (
            // Keeps what was already entered; an invalid value on this screen is dropped.
            <button
              type="button"
              onClick={() => save(stepError() ? { ...tape, [tapeStep.key]: '' } : tape)}
              className="min-h-[44px] w-full text-sm font-semibold text-brand-600"
            >
              Skip the rest and save
            </button>
          )}
        </div>
      )}
    </form>
  )
}

const GOAL_LABEL: Record<BodyGoal, string> = {
  lose_fat: 'Lose fat', build_muscle: 'Build muscle', gain_weight: 'Gain weight', stay_fit: 'Stay fit',
}

const TRACK_TEXT = { ahead: 'You are ahead of plan', on_track: 'You are on track', behind: 'You are a little behind' } as const

const NOTE_CLASS = {
  warn: 'bg-amber-50 text-amber-700', good: 'bg-emerald-50 text-emerald-700', neutral: 'bg-surface-card text-slate-700',
} as const

/** One message in its own tinted box, so stacked verdicts and warnings do not read as one paragraph. */
function Note({ tone, icon: Icon, children }: { tone: keyof typeof NOTE_CLASS; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <div className={cn('flex gap-3 rounded-2xl p-3.5 text-sm font-semibold leading-relaxed', NOTE_CLASS[tone])}>
      <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
      <p>{children}</p>
    </div>
  )
}

/** Long advice lines, one per row with space between them. */
function TipList({ items, icon: Icon }: { items: string[]; icon: LucideIcon }) {
  return (
    <ul className="space-y-2.5">
      {items.map((t) => (
        <li key={t} className="flex gap-3 rounded-2xl bg-surface-card p-3.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Icon aria-hidden="true" className="h-4 w-4" />
          </span>
          <span className="text-sm leading-relaxed text-slate-600">{t}</span>
        </li>
      ))}
    </ul>
  )
}

/** Native details as a tinted brand row, so the two openable sections stand out. Closed by default. */
function Disclosure({ title, icon: Icon, className, children }: {
  title: string; icon: LucideIcon; className?: string; children: React.ReactNode
}) {
  return (
    <details className={cn('group', className)}>
      <summary className="flex min-h-[60px] cursor-pointer list-none items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-3 text-base font-bold text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 [&::-webkit-details-marker]:hidden">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-500 text-white">
          <Icon aria-hidden="true" className="h-5 w-5" />
        </span>
        <span className="flex-1">{title}</span>
        <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <div className="pt-3">{children}</div>
    </details>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface-card px-2 py-3 text-center">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-black tracking-tight text-slate-900">{value}</p>
    </div>
  )
}

/** Goal, target, progress bar and advice. Sits above the report. */
function GoalCard({ logs, profile, today, onSetTarget }: {
  logs: BodyLog[]; profile: BodyProfile; today: string; onSetTarget: () => void
}) {
  const weighed = logs.filter((l) => l.weightKg != null)
  const first = weighed[weighed.length - 1]
  const current = weighed[0]?.weightKg ?? null
  const hasTarget = profile.targetWeightKg != null && profile.targetDate != null
  const plan = hasTarget && first && current != null
    ? buildPlan({
        goal: profile.goal, heightCm: profile.heightCm, startWeightKg: first.weightKg as number,
        startDate: first.loggedOn, currentWeightKg: current,
        targetWeightKg: profile.targetWeightKg as number, targetDate: profile.targetDate as string,
      }, today)
    : null
  const tips = adviceFor(profile.goal, current ?? first?.weightKg ?? 60)
  const showStatus = plan && (plan.verdict === 'safe' || plan.verdict === 'too_fast' || plan.verdict === 'very_slow')
  const GoalIcon = GOALS.find((g) => g.value === profile.goal)?.icon ?? Target
  const tone = plan ? verdictTone(plan.verdict) : 'neutral'

  return (
    <section className="mb-6 space-y-4">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-500 text-white">
          <GoalIcon aria-hidden="true" className="h-6 w-6" />
        </span>
        <div>
          <p className="text-xs font-semibold text-slate-500">Your goal</p>
          <h2 className="text-lg font-bold text-slate-900">{GOAL_LABEL[profile.goal]}</h2>
        </div>
      </div>
      {profile.goal !== 'stay_fit' && !hasTarget && (
        <button type="button" onClick={onSetTarget} className="min-h-[44px] text-left text-sm font-semibold text-brand-600">
          Set a target weight and days
        </button>
      )}
      {hasTarget && current != null && (
        <div>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Now" value={`${fmtNum(current)} kg`} />
            <Stat label="Target" value={`${fmtNum(profile.targetWeightKg as number)} kg`} />
            <Stat label="Days left" value={plan && plan.daysLeft > 0 ? String(plan.daysLeft) : '-'} />
          </div>
          <p className="mt-2 text-center text-xs text-slate-500">Target date: {mediumDate(profile.targetDate as string)}</p>
        </div>
      )}
      {plan && (
        <>
          <div>
            <div
              role="progressbar" aria-label="Progress to target" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={plan.percentComplete}
              className="h-3 overflow-hidden rounded-full bg-surface-border"
            >
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${plan.percentComplete}%` }} />
            </div>
            <p className="mt-2 text-xs font-semibold text-slate-500">{plan.percentComplete}% of the way</p>
          </div>
          <div className="space-y-2.5">
            {showStatus && (
              <Note tone="neutral" icon={CalendarDays}>
                {TRACK_TEXT[plan.trackStatus]}. Expected today: {fmtNum(plan.expectedWeightToday)} kg.
              </Note>
            )}
            <Note tone={tone} icon={tone === 'warn' ? AlertTriangle : tone === 'good' ? Check : Target}>
              {planMessage(plan, profile.goal)}
            </Note>
            {plan.bmiWarning && <Note tone="warn" icon={AlertTriangle}>{BMI_WARNING_TEXT}</Note>}
          </div>
        </>
      )}
      {(hasTarget || profile.goal === 'stay_fit') && (
        <Disclosure title="Tips for you" icon={Lightbulb}>
          <TipList items={tips} icon={Check} />
        </Disclosure>
      )}
      <p className="text-xs text-slate-400">{NOT_MEDICAL_TEXT}</p>
    </section>
  )
}

/** Milestones, weekly template and eating lines. */
function PlanCard({ logs, profile, today }: { logs: BodyLog[]; profile: BodyProfile; today: string }) {
  const weighed = logs.filter((l) => l.weightKg != null)
  const first = weighed[weighed.length - 1]
  const current = weighed[0]?.weightKg ?? null
  const stayFit = profile.goal === 'stay_fit'
  const hasTarget = profile.targetWeightKg != null && profile.targetDate != null
  if (!first || current == null || (!stayFit && !hasTarget)) return null
  const plan = buildStructuredPlan({
    goal: profile.goal, heightCm: profile.heightCm, startWeightKg: first.weightKg as number, startDate: first.loggedOn,
    currentWeightKg: current, targetWeightKg: profile.targetWeightKg ?? current, targetDate: profile.targetDate ?? today,
  }, today)
  const sign = (profile.targetWeightKg ?? current) >= current ? 1 : -1
  const next = plan.checkpointsToday
  const heading = 'mb-3 text-xs font-bold uppercase tracking-widest text-slate-400'
  return (
    <Disclosure title="Your plan" icon={CalendarDays} className="mb-4">
      <div className="space-y-6 pb-2">
        {plan.milestones.length > 0 && (
          <section>
            <h3 className={heading}>Milestones</h3>
            {next && (
              <p className="mb-3 rounded-2xl bg-brand-50 p-3.5 text-sm font-semibold leading-relaxed text-brand-700">
                Next: {mediumDate(next.milestone.date)}, {fmtNum(next.milestone.expectedWeightKg)} kg.
                You are {fmtNum(Math.abs(next.diffKg))} kg {next.diffKg * sign >= 0 ? 'ahead of' : 'behind'} it.
              </p>
            )}
            <ol>
              {plan.milestones.map((m, i) => {
                const reached = (current - m.expectedWeightKg) * sign >= 0
                const isNext = next?.milestone.date === m.date
                return (
                  <li key={m.date} className="relative flex items-center gap-3 py-2.5">
                    {/* Joins this dot to the next one. */}
                    {i < plan.milestones.length - 1 && (
                      <span aria-hidden="true" className="absolute left-[11px] top-1/2 h-full w-0.5 bg-surface-border" />
                    )}
                    <span
                      className={cn(
                        'relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2',
                        reached ? 'border-emerald-500 bg-emerald-500 text-white'
                          : isNext ? 'border-brand-500 bg-brand-50' : 'border-surface-border bg-surface-card',
                      )}
                    >
                      {reached && <Check className="h-3.5 w-3.5" aria-label="Reached" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cn('text-sm font-bold', isNext ? 'text-brand-700' : 'text-slate-900')}>Week {m.week}</p>
                      <p className="text-xs text-slate-500">{mediumDate(m.date)}</p>
                    </div>
                    <span className="text-base font-black text-slate-900">{fmtNum(m.expectedWeightKg)} kg</span>
                  </li>
                )
              })}
            </ol>
          </section>
        )}
        <section>
          <h3 className={heading}>Every week</h3>
          <TipList items={plan.weekly} icon={Dumbbell} />
        </section>
        <section>
          <h3 className={heading}>Eating</h3>
          <TipList items={plan.nutrition} icon={Utensils} />
        </section>
      </div>
    </Disclosure>
  )
}

function ReportCard({ logs, profile }: { logs: BodyLog[]; profile: BodyProfile }) {
  const report = buildReport(logs, profile)
  const rows = report.rows.filter((r) => r.latest != null)
  const bmiRow = report.rows.find((r) => r.key === 'bmi')
  const latestBmi = bmiRow?.latest ?? null
  const fmt = (n: number | null) => (n == null ? '-' : fmtNum(n))
  return (
    <section className="tile mb-4 p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900">Your report</h2>
        {latestBmi != null && (
          <span className="rounded-full bg-surface-secondary px-3 py-1 text-xs font-bold text-slate-700">
            BMI {fmtNum(latestBmi)} · {bmiCategory(latestBmi)}
          </span>
        )}
      </div>
      <div className="mt-3 grid grid-cols-[1fr_auto_auto_auto] items-baseline gap-x-3 gap-y-2 text-sm">
        <span className="text-xs font-bold uppercase tracking-widest text-slate-400">Metric</span>
        <span className="text-right text-xs font-bold uppercase tracking-widest text-slate-400">Start</span>
        <span className="text-right text-xs font-bold uppercase tracking-widest text-slate-400">Now</span>
        <span className="text-right text-xs font-bold uppercase tracking-widest text-slate-400">Change</span>
        {rows.map((r) => (
          <div key={r.key} className="contents">
            <span className="font-semibold text-slate-700">{r.label}{r.unit && <span className="text-slate-400"> {r.unit}</span>}</span>
            <span className="text-right text-slate-500">{fmt(r.start)}</span>
            <span className="text-right font-bold text-slate-900">{fmt(r.latest)}</span>
            <span className={cn('text-right font-bold', TONE_CLASS[r.tone])}>
              {r.change == null ? '-' : `${r.change > 0 ? '+' : ''}${fmtNum(r.change)}`}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-400">For tracking only, not medical advice.</p>
    </section>
  )
}

interface EditDraft { height: string; goal: BodyGoal; targetWeight: string; targetDays: string }

function daysLeft(profile: BodyProfile, today: string): number | null {
  return profile.targetDate != null ? dayNumber(profile.targetDate) - dayNumber(today) : null
}

function editDraftFrom(profile: BodyProfile, today: string): EditDraft {
  const left = daysLeft(profile, today)
  return {
    height: String(profile.heightCm),
    goal: profile.goal,
    targetWeight: profile.targetWeightKg != null ? String(profile.targetWeightKg) : '',
    targetDays: left != null && left >= 1 ? String(left) : '',
  }
}

function EditProfile({ draft, setDraft, passed, basis, today, open, setOpen, error, onSubmit }: {
  draft: EditDraft; setDraft: (d: EditDraft) => void; passed: boolean
  basis: Omit<PlanBasis, 'heightCm'>; today: string
  open: boolean; setOpen: (v: boolean) => void; error: string | null; onSubmit: () => void
}) {
  const { height, goal, targetWeight, targetDays } = draft
  const set = (fields: Partial<EditDraft>) => setDraft({ ...draft, ...fields })

  return (
    <Sheet open={open} onOpenChange={setOpen} title="Body profile" description="Height, goal and target weight">
      <form onSubmit={(e) => { e.preventDefault(); onSubmit() }} className="space-y-4 pt-2" noValidate>
        <Field label="Height (cm)">
          <input
            type="number" inputMode="decimal" step="0.1" min="100" max="230"
            value={height} onChange={(e) => set({ height: e.target.value })} className={numberInput}
          />
        </Field>
        <div>
          <span className="text-xs font-semibold text-slate-500">Goal</span>
          <div className="mt-1"><GoalPicker value={goal} onChange={(g) => set({ goal: g })} /></div>
        </div>
        <TargetFields
          goal={goal} today={today} basis={{ ...basis, heightCm: Number(height) }}
          editing passed={passed}
          weight={targetWeight} days={targetDays}
          onWeight={(v) => set({ targetWeight: v })} onDays={(v) => set({ targetDays: v })}
        />
        {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={() => setOpen(false)} className="btn-secondary min-h-[44px] rounded-full flex-1">Cancel</button>
          <button type="submit" className="btn-primary min-h-[44px] rounded-full flex-1">Save</button>
        </div>
      </form>
    </Sheet>
  )
}

const STILL_SAVING = 'Still saving your last change. Try again in a moment.'

export function BodyClient({ logs: serverLogs, profile: serverProfile, today, memberName }: {
  logs: BodyLog[]; profile: BodyProfile | null; today: string; memberName: string
}) {
  const server = useMemo<BodyState>(() => ({ logs: serverLogs, profile: serverProfile }), [serverLogs, serverProfile])
  const { value, mutate, isPending } = useOptimistic(server)
  const { logs, profile } = value
  const [weight, setWeight] = useState('')
  const [tape, setTape] = useState<Tape>(EMPTY_TAPE)
  const [date, setDate] = useState(today)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'weight' | 'details'>('weight')
  const [editOpen, setEditOpen] = useState(false)
  const [editDraft, setEditDraft] = useState<EditDraft>(() => serverProfile
    ? editDraftFrom(serverProfile, today)
    : { height: '', goal: 'stay_fit', targetWeight: '', targetDays: '' })
  const [editError, setEditError] = useState<string | null>(null)
  const [logOpen, setLogOpen] = useState(false)
  const [baselineDraft, setBaselineDraft] = useState<BaselineDraft | null>(null)

  // A rollback runs after the tap's render: it needs what is on screen NOW, and whether we still are.
  const now = useRef({ logOpen, editOpen, weight, tape, editDraft })
  now.current = { logOpen, editOpen, weight, tape, editDraft }
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  function saveBaseline(d: BaselineDraft) {
    const target = targetBody(d.goal as BodyGoal, d.targetWeight, d.targetDays, today)
    if ('error' in target) return
    const profileBody = { height_cm: Number(d.height), goal: d.goal as BodyGoal, ...target.fields }
    const logBody = { logged_on: today, weight_kg: Number(d.weight), ...tapeBody(d.tape) }
    const entry = logFromBody(tempId(), logBody)
    const nextProfile = profileFromBody(profileBody)
    setBaselineDraft(null)
    void mutate({
      key: 'baseline',
      apply: (v) => ({ profile: nextProfile, logs: upsertLog(v.logs, entry) }),
      commit: async () => {
        // Profile first: if the log fails, a retry simply saves the same profile again.
        await api.post('/api/member/body-profile', profileBody)
        return api.post<{ data: { id: string } }>('/api/member/body-logs', logBody)
      },
      confirm: (res) => (v) => ({ profile: nextProfile, logs: upsertLog(v.logs, { ...entry, id: res.data.id }) }),
      onRollback: (err) => {
        if (!mounted.current) return false
        setLogOpen(false)
        setEditOpen(false)
        setBaselineDraft({ ...d, error: optimisticErrorMessage(err) })
        return true
      },
    })
  }

  if (!profile || logs.length === 0) {
    return (
      <>
        <MemberTopBar variant="root" title="Progress" memberName={memberName} />
        {/* Fills what is left between the top bar and the bottom nav, so the setup uses the whole screen without a forced scroll. */}
        <div className="page-container flex min-h-[calc(100dvh-var(--bottom-nav-height)-var(--pwa-safe-bottom)-6.5rem)] flex-col py-4">
          <Baseline profile={profile} today={today} draft={baselineDraft} onSave={saveBaseline} />
        </div>
      </>
    )
  }

  const settingUp = isPending('baseline')
  const monthlyDue = measurementsDue(logs, today)
  const weighDue = weighInDue(logs, today)
  const latestWeight = logs.find((l) => l.weightKg != null)?.weightKg ?? null
  const firstWeighed = logs.filter((l) => l.weightKg != null).pop()
  const previewBmi = weight.trim() !== '' && Number(weight) > 0 ? bmi(Number(weight), profile.heightCm) : null

  const setTapeField = (k: TapeKey, v: string) => setTape((t) => ({ ...t, [k]: v }))

  function openEdit() {
    setEditDraft(editDraftFrom(profile as BodyProfile, today))
    setEditError(null)
    setEditOpen(true)
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const body: Record<string, unknown> = { logged_on: date || today, ...tapeBody(tape) }
    if (weight.trim() !== '') body.weight_kg = Number(weight)
    if (Object.keys(body).length === 1) {
      setError('Enter your weight or a measurement.')
      return
    }
    const key = `day:${body.logged_on}`
    const problem = logProblem(body, yearAgo(today), today) ?? (isPending(key) ? STILL_SAVING : null)
    if (problem) {
      setError(problem)
      return
    }
    const sent = { weight, tape, date }
    const entry = logFromBody(tempId(), body)
    setLogOpen(false)
    void mutate({
      key,
      apply: (v) => ({ ...v, logs: upsertLog(v.logs, entry) }),
      commit: () => api.post<{ data: { id: string } }>('/api/member/body-logs', body),
      confirm: (res) => (v) => ({ ...v, logs: upsertLog(v.logs, { ...entry, id: res.data.id }) }),
      // Cleared only now, and only if the member has not started typing the next entry.
      onSuccess: () => {
        setWeight((w) => (w === sent.weight ? '' : w))
        setTape((t) => (t === sent.tape ? EMPTY_TAPE : t))
      },
      onRollback: (err) => {
        const ui = now.current
        // Gone, or busy with something else: leave their screen alone and let the toast say it.
        if (!mounted.current || ui.editOpen || (ui.logOpen && (ui.weight !== sent.weight || ui.tape !== sent.tape))) return false
        setWeight(sent.weight)
        setTape(sent.tape)
        setDate(sent.date)
        setError(optimisticErrorMessage(err))
        setLogOpen(true)
        return true
      },
    })
  }

  function saveProfile() {
    const sent = editDraft
    setEditError(null)
    const target = targetBody(sent.goal, sent.targetWeight, sent.targetDays, today)
    if ('error' in target) {
      setEditError(target.error)
      return
    }
    const body = { height_cm: Number(sent.height), goal: sent.goal, ...target.fields }
    const problem = profileProblem(body) ?? (isPending('profile') ? STILL_SAVING : null)
    if (problem) {
      setEditError(problem)
      return
    }
    const next = profileFromBody(body)
    setEditOpen(false)
    void mutate({
      key: 'profile',
      apply: (v) => ({ ...v, profile: next }),
      commit: () => api.post('/api/member/body-profile', body),
      onRollback: (err) => {
        const ui = now.current
        if (!mounted.current || ui.logOpen || (ui.editOpen && ui.editDraft !== sent)) return false
        setEditDraft(sent)
        setEditError(optimisticErrorMessage(err))
        setEditOpen(true)
        return true
      },
    })
  }

  function remove(l: BodyLog) {
    if (!window.confirm(`Delete the entry for ${longDate(l.loggedOn)}?`)) return
    void mutate({
      key: `day:${l.loggedOn}`,
      apply: (v) => ({ ...v, logs: removeById(v.logs, l.id) }),
      commit: () => api.delete(`/api/member/body-logs/${l.id}`),
    })
  }

  const passedTarget = (daysLeft(profile, today) ?? 1) < 1

  return (
    <>
      <MemberTopBar
        variant="root" title="Progress" memberName={memberName}
        actions={
          <>
            <button
              type="button" onClick={() => { setError(null); setLogOpen(true) }} disabled={settingUp}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-brand-500 px-4 text-sm font-bold text-white disabled:opacity-60"
            >
              <Plus aria-hidden="true" className="h-4 w-4" /> Log
            </button>
            <button
              type="button" onClick={openEdit} disabled={settingUp} aria-label="Edit body profile"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-slate-700 disabled:opacity-60"
            >
              <SlidersHorizontal aria-hidden="true" className="h-5 w-5" />
            </button>
          </>
        }
      />

      <div className="page-container pb-6 pt-4">
        <GoalCard logs={logs} profile={profile} today={today} onSetTarget={openEdit} />

        <FadeIn delay={40}>
          <section className="mb-6">
            <WeightChart logs={logs} />
          </section>
        </FadeIn>

        <PlanCard logs={logs} profile={profile} today={today} />

        <ReportCard logs={logs} profile={profile} />

        <details className="group">
          <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 rounded-xl text-base font-bold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 [&::-webkit-details-marker]:hidden">
            Entries ({logs.length})
            <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
          </summary>
          <ul className="divide-y divide-surface-border">
            {logs.map((l) => {
              const extra = measurementText(l)
              const saving = isTempId(l.id) || isPending(`day:${l.loggedOn}`)
              return (
                <li key={l.loggedOn} aria-busy={saving} className={cn('flex items-center gap-3 py-3', saving && 'opacity-60')}>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900">
                      {l.weightKg != null ? `${fmtNum(l.weightKg)} kg` : 'Measurements'}
                      <span className="ml-2 text-xs font-semibold text-slate-400">{longDate(l.loggedOn)}</span>
                    </p>
                    {extra && <p className="mt-0.5 text-xs text-slate-500">{extra}</p>}
                  </div>
                  {saving ? (
                    <span className="text-xs font-semibold text-slate-500">Saving</span>
                  ) : (
                    <button
                      type="button" onClick={() => remove(l)}
                      aria-label={`Delete entry for ${longDate(l.loggedOn)}`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </details>
      </div>

      <Sheet open={logOpen} onOpenChange={setLogOpen} title="Weekly weigh-in">
        <form onSubmit={save} className="space-y-4 pt-2" noValidate>
          {weighDue && <p className="text-sm font-semibold text-brand-600">Time for your weekly weigh-in</p>}
          <div role="tablist" aria-label="What to update" className="grid grid-cols-2 gap-1 rounded-full bg-surface-secondary p-1">
            {([['weight', 'Weight'], ['details', 'More details']] as const).map(([key, label]) => (
              <button
                key={key} type="button" role="tab" aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={cn(
                  'relative min-h-[44px] rounded-full text-sm font-bold transition-colors',
                  tab === key ? 'bg-surface-card text-slate-900 shadow-sm' : 'text-slate-500',
                )}
              >
                {label}
                {key === 'details' && monthlyDue && tab !== 'details' && (
                  <span aria-label="Due this month" className="absolute right-3 top-2.5 h-2 w-2 rounded-full bg-brand-500" />
                )}
              </button>
            ))}
          </div>

          {tab === 'weight' ? (
            <>
              <Field label="Weight (kg)">
                <input
                  type="number" inputMode="decimal" step="0.1" min="20" max="300"
                  value={weight} onChange={(e) => setWeight(e.target.value)}
                  placeholder={latestWeight != null ? `Last: ${fmtNum(latestWeight)}` : undefined}
                  className={cn(numberInput, 'text-lg font-bold')}
                />
                {previewBmi != null && (
                  <span className="mt-0.5 block text-xs text-slate-500">BMI {fmtNum(previewBmi)} · {bmiCategory(previewBmi)}</span>
                )}
              </Field>
              {monthlyDue && (
                <button
                  type="button" onClick={() => setTab('details')}
                  className="min-h-[44px] w-full rounded-2xl border border-brand-500 bg-brand-50 px-3 text-left text-sm font-semibold text-brand-700"
                >
                  Monthly check-in is due. Add your measurements
                </button>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                {monthlyDue ? 'Monthly check-in: ' : ''}Same time of day, same way each time. Fill in only what you measured.
              </p>
              <TapeFields value={tape} onChange={setTapeField} />
            </div>
          )}

          <Field label="Date">
            <input
              type="date" value={date} min={yearAgo(today)} max={today}
              onChange={(e) => setDate(e.target.value)}
              className={numberInput}
            />
          </Field>

          {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}

          <button type="submit" className="btn-primary min-h-[44px] rounded-full w-full">
            Save
          </button>
        </form>
      </Sheet>

      <EditProfile
        draft={editDraft} setDraft={setEditDraft} passed={passedTarget} error={editError}
        today={today} open={editOpen} setOpen={setEditOpen} onSubmit={saveProfile}
        basis={{
          startWeightKg: firstWeighed?.weightKg ?? 0, startDate: firstWeighed?.loggedOn ?? today,
          currentWeightKg: latestWeight ?? 0,
        }}
      />
    </>
  )
}
