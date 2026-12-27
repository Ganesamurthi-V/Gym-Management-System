'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle, BarChart3, CalendarDays, Check, ChevronDown, ChevronLeft, Dumbbell, Flame, HeartPulse, Target, Trash2,
  TrendingUp, type LucideIcon,
} from 'lucide-react'
import { api, GymFlowAPIError } from '@/lib/api/client'
import { WeightChart } from '@/components/member/WeightChart'
import { dayNumber, fmtNum, longDate, mediumDate } from '@/lib/progress/chart'
import {
  BMI_WARNING_TEXT, NOT_MEDICAL_TEXT, TARGET_MAX_DAYS, addDaysIso, adviceFor, buildPlan, buildStructuredPlan, planMessage,
  verdictTone,
} from '@/lib/progress/plan'
import { bmi, bmiCategory, buildReport, measurementsDue, weighInDue, type Tone } from '@/lib/progress/report'
import { cn } from '@/lib/utils'
import { FadeIn, Sheet } from '@/components/ui/motion'
import { NotificationBell } from '@/components/member/NotificationBell'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { DialRing } from '@/components/member/DialRing'
import { LinkRow } from '@/components/member/Rows'
import { VisitsCard } from '../VisitsCard'
import type { VisitSummary } from '@/lib/progress/visits'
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

function errText(err: unknown, fallback: string): string {
  return err instanceof GymFlowAPIError ? err.message : fallback
}

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[15px] font-semibold leading-5 text-slate-900">{label}</span>
      {children}
      {help && <span className="mt-1.5 block text-sm leading-[19px] text-slate-500">{help}</span>}
    </label>
  )
}

/** A field with its unit written inside it, on the right. */
function Unit({ unit, children }: { unit: string; children: React.ReactNode }) {
  return (
    <span className="relative block">
      {children}
      <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-base text-slate-500">{unit}</span>
    </span>
  )
}

const numberInput = 'pill-field pr-14'

function TapeFields({ value, onChange }: { value: Tape; onChange: (key: TapeKey, v: string) => void }) {
  return (
    <div className="space-y-3">
      {TAPE.map(({ key, label, help }) => (
        <Field key={key} label={label} help={help}>
          <Unit unit="cm">
            <input
              type="number" inputMode="decimal" step="0.1" min="10" max="250"
              value={value[key]} onChange={(e) => onChange(key, e.target.value)}
              className={numberInput}
            />
          </Unit>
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

const bigInput = cn(numberInput, 'h-[84px] text-[42px]')

const outside = (v: string, min: number, max: number) => v.trim() === '' || !(Number(v) >= min && Number(v) <= max)

/** First-time setup: a Start button, then one question at a time, saved once as the baseline. */
function Baseline({ profile, today, memberName, latestNoticeAt, onSaved }: {
  profile: BodyProfile | null; today: string; memberName: string; latestNoticeAt: string | null; onSaved: () => void
}) {
  const [height, setHeight] = useState(profile ? String(profile.heightCm) : '')
  const [goal, setGoal] = useState<BodyGoal | null>(profile?.goal ?? null)
  const [weight, setWeight] = useState('')
  const [targetWeight, setTargetWeight] = useState('')
  const [targetDays, setTargetDays] = useState('')
  const [tape, setTape] = useState<Tape>(EMPTY_TAPE)
  const [index, setIndex] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (index == null) {
    return (
      <>
        <MemberTopBar variant="root" title="Progress" memberName={memberName} actions={<NotificationBell latestAt={latestNoticeAt} />} />
        <MemberHero className="pb-14 [@media(min-width:768px)_and_(max-height:500px)]:pb-4">
          {/* A phone held sideways: ring beside the words, so Start is in the first view. */}
          <div className="flex flex-col items-center pt-6 text-center [@media(min-width:768px)_and_(max-height:500px)]:flex-row [@media(min-width:768px)_and_(max-height:500px)]:justify-center [@media(min-width:768px)_and_(max-height:500px)]:gap-8 [@media(min-width:768px)_and_(max-height:500px)]:pt-0">
            <DialRing value={0} label="No progress yet">
              <BarChart3 aria-hidden="true" className="h-16 w-16" strokeWidth={1.5} />
            </DialRing>
            <div className="flex flex-col items-center">
              <HeroTitle className="mt-8 text-[30px] leading-9 [@media(min-width:768px)_and_(max-height:500px)]:mt-0">Track your progress</HeroTitle>
              <HeroText className="mt-2 max-w-[17rem] text-[17px] leading-[25px]">
                Answer a few quick questions to save your starting point.
              </HeroText>
            </div>
          </div>
        </MemberHero>
        <MemberBody className="pt-8 [@media(min-width:768px)_and_(max-height:500px)]:pt-4">
          <button type="button" onClick={() => setIndex(0)} className="pill-btn">
            Start
          </button>
        </MemberBody>
      </>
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

  async function save(tapeValues: Tape) {
    const target = targetBody(goal as BodyGoal, targetWeight, targetDays, today)
    if ('error' in target) {
      setError(target.error)
      return
    }
    setError(null)
    setSaving(true)
    try {
      // Profile first: if the log fails, a retry simply saves the same profile again.
      await api.post('/api/member/body-profile', { height_cm: Number(height), goal, ...target.fields })
      await api.post('/api/member/body-logs', { logged_on: today, weight_kg: Number(weight), ...tapeBody(tapeValues) })
      onSaved()
    } catch (err) {
      setError(errText(err, 'Could not save. Try again.'))
    } finally {
      setSaving(false)
    }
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
    <form onSubmit={next} noValidate>
      {/* Takes the top bar's place while the questions run; same safe-area handling as MemberTopBar. */}
      <header className="sticky top-0 [@media(max-height:500px)]:relative z-[var(--z-sticky)] -mt-[env(safe-area-inset-top,0px)] bg-hero pt-[env(safe-area-inset-top,0px)] text-white">
        <div className="page-container flex h-[68px] items-center gap-1.5">
          <button
            type="button" onClick={() => go(index === 0 ? null : index - 1)} disabled={saving} aria-label="Back"
            className="-ml-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            <ChevronLeft aria-hidden="true" className="h-6 w-6" strokeWidth={1.75} />
          </button>
          <div
            role="progressbar" aria-label="Setup progress" aria-valuemin={1} aria-valuemax={steps.length}
            aria-valuenow={index + 1} aria-valuetext={`Step ${index + 1} of ${steps.length}`}
            className="h-[5px] flex-1 overflow-hidden rounded-full bg-hero-track"
          >
            <div className="h-full rounded-full bg-hero-silver transition-all" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
          </div>
          <p aria-hidden="true" className="shrink-0 pl-2.5 text-[15px] font-semibold text-hero-muted">{index + 1} of {steps.length}</p>
        </div>
      </header>

      <MemberHero className="pb-7">
        <div className="pt-2.5">
          <HeroTitle className="text-[30px] leading-9">
            {tapeStep ? `${tapeStep.label} measurement` : STEP_TITLE[step as keyof typeof STEP_TITLE]}
          </HeroTitle>
          {step === 'weight' && <HeroText className="mt-1">Measure in the morning, same way each time.</HeroText>}
          {step === 'target' && <HeroText className="mt-1">Optional. You can set it later.</HeroText>}
          {tapeStep && <HeroText className="mt-1">Optional. {tapeStep.help}.</HeroText>}
        </div>
      </MemberHero>

      <MemberBody className="pt-[18px]">
        {/* Keyed so each step mounts fresh and autoFocus opens the keyboard again. */}
        <FadeIn key={step}>
          {step === 'height' && (
            <div className="tile-float p-5">
              <Field label="Height">
                <Unit unit="cm">
                  <input
                    autoFocus type="number" inputMode="decimal" step="0.1" min="100" max="230"
                    value={height} onChange={(e) => setHeight(e.target.value)} className={bigInput}
                  />
                </Unit>
              </Field>
            </div>
          )}
          {step === 'goal' && <GoalPicker large value={goal} onChange={pickGoal} />}
          {step === 'weight' && (
            <div className="tile-float p-5">
              <Field label="Weight">
                <Unit unit="kg">
                  <input
                    autoFocus type="number" inputMode="decimal" step="0.1" min="20" max="300"
                    value={weight} onChange={(e) => setWeight(e.target.value)} className={bigInput}
                  />
                </Unit>
              </Field>
            </div>
          )}
          {step === 'target' && (
            <div className="tile-float p-5">
              <TargetFields
                goal={goal} today={today}
                basis={{ heightCm: Number(height), startWeightKg: Number(weight), startDate: today, currentWeightKg: Number(weight) }}
                weight={targetWeight} days={targetDays} onWeight={setTargetWeight} onDays={setTargetDays}
              />
            </div>
          )}
          {tapeStep && (
            <div className="tile-float p-5">
              <Field label={tapeStep.label}>
                <Unit unit="cm">
                  <input
                    autoFocus type="number" inputMode="decimal" step="0.1" min="10" max="250"
                    value={tape[tapeStep.key]}
                    onChange={(e) => setTape((t) => ({ ...t, [tapeStep.key]: e.target.value }))}
                    className={bigInput}
                  />
                </Unit>
              </Field>
            </div>
          )}
        </FadeIn>

        {error && <p role="alert" className="text-[15px] font-semibold text-red-600">{error}</p>}

        {step !== 'goal' && (
          <div className="flex flex-col gap-2">
            <button type="submit" disabled={saving} className="pill-btn">
              {saving ? 'Saving…' : isLast ? 'Save' : empty ? 'Skip' : 'Next'}
            </button>
            {tapeStep && !isLast && (
              // Keeps what was already entered; an invalid value on this screen is dropped.
              <button
                type="button" disabled={saving}
                onClick={() => save(stepError() ? { ...tape, [tapeStep.key]: '' } : tape)}
                className="min-h-[48px] w-full text-base font-semibold text-slate-500"
              >
                Skip the rest and save
              </button>
            )}
          </div>
        )}
      </MemberBody>
    </form>
  )
}

const GOAL_LABEL: Record<BodyGoal, string> = {
  lose_fat: 'Lose fat', build_muscle: 'Build muscle', gain_weight: 'Gain weight', stay_fit: 'Stay fit',
}

const TRACK_TEXT = { ahead: 'You are ahead of plan', on_track: 'You are on track', behind: 'You are a little behind' } as const

const NOTE_CLASS = { warn: 'text-amber-700', good: 'text-emerald-700', neutral: 'text-slate-900' } as const

/** One message with its own icon, so stacked verdicts and warnings do not read as one paragraph. */
function Note({ tone, icon: Icon, children }: { tone: keyof typeof NOTE_CLASS; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <div className={cn('flex gap-3 text-base leading-[23px]', NOTE_CLASS[tone])}>
      <Icon aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" />
      <p className="min-w-0">{children}</p>
    </div>
  )
}

/** Long advice lines, one per row with space between them. */
function TipList({ items }: { items: string[] }) {
  return (
    <ul className="space-y-2.5">
      {items.map((t) => (
        <li key={t} className="flex gap-3 text-base leading-[23px] text-slate-900">
          <Check aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0 text-slate-500" />
          <span className="min-w-0">{t}</span>
        </li>
      ))}
    </ul>
  )
}

const CARD_TITLE = 'text-[19px] font-bold leading-[26px] tracking-[-0.01em] text-slate-900'

/** Native details as a card with a tappable heading. Closed by default. */
function Disclosure({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group tile">
      <summary className={cn(CARD_TITLE, 'flex min-h-[64px] cursor-pointer list-none items-center justify-between gap-3 rounded-3xl px-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emphasis [&::-webkit-details-marker]:hidden')}>
        <span>{title}</span>
        <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-600 transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-[18px] pb-[18px]">{children}</div>
    </details>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 flex-1 border-l border-surface-border pl-2.5 first:border-l-0 first:pl-0 xs:pl-3.5">
      <p className="text-[15px] leading-5 text-slate-500">{label}</p>
      <p className="break-words text-[19px] font-semibold leading-[30px] text-slate-900 xs:text-[22px]">{value}</p>
    </div>
  )
}

/** Goal, target, progress bar and advice. Sits above the report. */
function GoalCard({ logs, profile, today, onSetTarget, onLog }: {
  logs: BodyLog[]; profile: BodyProfile; today: string; onSetTarget: () => void; onLog: () => void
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
  const showStatus = plan && (plan.verdict === 'safe' || plan.verdict === 'too_fast' || plan.verdict === 'very_slow')
  const tone = plan ? verdictTone(plan.verdict) : 'neutral'

  return (
    <section className="tile-float space-y-3.5 p-[18px]">
      <h2 className={CARD_TITLE}>{GOAL_LABEL[profile.goal]}</h2>
      {current != null && (
        <div>
          <div className="flex">
            <Stat label="Now" value={`${fmtNum(current)} kg`} />
            {hasTarget && (
              <>
                <Stat label="Target" value={`${fmtNum(profile.targetWeightKg as number)} kg`} />
                <Stat label="Days left" value={plan && plan.daysLeft > 0 ? String(plan.daysLeft) : '-'} />
              </>
            )}
          </div>
          {hasTarget && <p className="mt-1 text-sm text-slate-500">Target date: {mediumDate(profile.targetDate as string)}</p>}
        </div>
      )}
      {profile.goal !== 'stay_fit' && !hasTarget && (
        <button type="button" onClick={onSetTarget} className="min-h-[44px] text-left text-base font-semibold text-slate-900 underline underline-offset-4">
          Set a target weight and days
        </button>
      )}
      {plan && (
        <>
          <div>
            <div
              role="progressbar" aria-label="Progress to target" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={plan.percentComplete}
              className="h-2 overflow-hidden rounded-full bg-slate-100"
            >
              <div className="h-full rounded-full bg-emphasis" style={{ width: `${plan.percentComplete}%` }} />
            </div>
            <p className="mt-2 text-sm font-semibold text-slate-500">{plan.percentComplete}% of the way</p>
          </div>
          <div className="space-y-2.5 border-t border-surface-border pt-3.5">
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
      <div className="flex gap-2.5">
        <button type="button" onClick={onSetTarget} className="pill-btn-outline min-h-[48px] px-3">Edit goal</button>
        <button type="button" onClick={onLog} className="pill-btn min-h-[48px] px-3 text-base">Log weight</button>
      </div>
      <p className="text-sm text-slate-500">{NOT_MEDICAL_TEXT}</p>
    </section>
  )
}

/** Advice for the goal. Shown once there is a target to work towards, or for "Stay fit". */
function TipsCard({ logs, profile }: { logs: BodyLog[]; profile: BodyProfile }) {
  const hasTarget = profile.targetWeightKg != null && profile.targetDate != null
  if (!hasTarget && profile.goal !== 'stay_fit') return null
  const weighed = logs.filter((l) => l.weightKg != null)
  const tips = adviceFor(profile.goal, weighed[0]?.weightKg ?? 60)
  return (
    <Disclosure title="Tips for you">
      <TipList items={tips} />
    </Disclosure>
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
  const heading = 'mb-3 text-base font-bold leading-[22px] text-slate-900'
  return (
    <Disclosure title="Your plan">
      <div className="space-y-5">
        {plan.milestones.length > 0 && (
          <section>
            <h3 className={heading}>Milestones</h3>
            {next && (
              <p className="mb-3 rounded-2xl bg-slate-100 p-3.5 text-[15px] font-semibold leading-[22px] text-slate-900">
                Next: {mediumDate(next.milestone.date)}, {fmtNum(next.milestone.expectedWeightKg)} kg.
                You are {fmtNum(Math.abs(next.diffKg))} kg {next.diffKg * sign >= 0 ? 'ahead of' : 'behind'} it.
              </p>
            )}
            <ol>
              {plan.milestones.map((m, i) => {
                const reached = (current - m.expectedWeightKg) * sign >= 0
                const isNext = next?.milestone.date === m.date
                return (
                  <li key={m.date} className="relative flex min-h-[58px] items-center gap-3.5 py-2.5">
                    {/* Joins this dot to the next one. */}
                    {i < plan.milestones.length - 1 && (
                      <span aria-hidden="true" className="absolute left-[13px] top-1/2 h-full w-0.5 bg-surface-border" />
                    )}
                    <span
                      className={cn(
                        'relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2',
                        reached ? 'border-emphasis bg-emphasis text-emphasis-fg'
                          : isNext ? 'border-emphasis bg-surface-card' : 'border-slate-200 bg-surface-card',
                      )}
                    >
                      {reached && <Check className="h-3.5 w-3.5" aria-label="Reached" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cn('text-base leading-[21px] text-slate-900', isNext ? 'font-bold' : 'font-semibold')}>Week {m.week}</p>
                      <p className="text-sm leading-[18px] text-slate-500">{mediumDate(m.date)}</p>
                    </div>
                    <span className="shrink-0 text-[17px] font-semibold text-slate-900">{fmtNum(m.expectedWeightKg)} kg</span>
                  </li>
                )
              })}
            </ol>
          </section>
        )}
        <section>
          <h3 className={heading}>Every week</h3>
          <TipList items={plan.weekly} />
        </section>
        <section>
          <h3 className={heading}>Eating</h3>
          <TipList items={plan.nutrition} />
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
    <section className="tile p-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={CARD_TITLE}>Your report</h2>
        {latestBmi != null && (
          <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-900">
            BMI {fmtNum(latestBmi)}, {bmiCategory(latestBmi).toLowerCase()}
          </span>
        )}
      </div>
      <table className="mt-3.5 w-full border-collapse text-right text-[15px] xs:text-base">
        <thead>
          <tr className="border-b border-surface-border text-sm text-slate-500">
            <th scope="col" className="pb-2 text-left font-medium">Measure</th>
            <th scope="col" className="pb-2 pl-2 font-medium">Start</th>
            <th scope="col" className="pb-2 pl-2 font-medium">Now</th>
            <th scope="col" className="pb-2 pl-2 font-medium">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-surface-border">
              <th scope="row" className="h-[46px] py-1 text-left font-semibold text-slate-900">
                {r.label}{r.unit && `, ${r.unit}`}
              </th>
              <td className="pl-2 text-slate-500">{fmt(r.start)}</td>
              <td className="pl-2 font-semibold text-slate-900">{fmt(r.latest)}</td>
              <td className={cn('pl-2 font-semibold', TONE_CLASS[r.tone])}>
                {r.change == null ? '-' : `${r.change > 0 ? '+' : ''}${fmtNum(r.change)}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-sm leading-[19px] text-slate-500">For tracking only, not medical advice.</p>
    </section>
  )
}

function EditProfile({ profile, basis, today, open, setOpen, onDone }: {
  profile: BodyProfile; basis: Omit<PlanBasis, 'heightCm'>; today: string
  open: boolean; setOpen: (v: boolean) => void; onDone: () => void
}) {
  const [height, setHeight] = useState(String(profile.heightCm))
  const [goal, setGoal] = useState<BodyGoal>(profile.goal)
  const [targetWeight, setTargetWeight] = useState(profile.targetWeightKg != null ? String(profile.targetWeightKg) : '')
  const left = profile.targetDate != null ? dayNumber(profile.targetDate) - dayNumber(today) : null
  const passed = left != null && left < 1
  const [targetDays, setTargetDays] = useState(left != null && left >= 1 ? String(left) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const target = targetBody(goal, targetWeight, targetDays, today)
    if ('error' in target) {
      setError(target.error)
      return
    }
    setSaving(true)
    try {
      await api.post('/api/member/body-profile', { height_cm: Number(height), goal, ...target.fields })
      setOpen(false)
      onDone()
    } catch (err) {
      setError(errText(err, 'Could not save. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={setOpen} title="Body profile" description="Height, goal and target weight">
      <form onSubmit={save} className="space-y-4 pt-2" noValidate>
        <Field label="Height">
          <Unit unit="cm">
            <input
              type="number" inputMode="decimal" step="0.1" min="100" max="230"
              value={height} onChange={(e) => setHeight(e.target.value)} className={numberInput}
            />
          </Unit>
        </Field>
        <div>
          <span className="mb-2 block text-[15px] font-semibold leading-5 text-slate-900">Goal</span>
          <GoalPicker value={goal} onChange={setGoal} />
        </div>
        <TargetFields
          goal={goal} today={today} basis={{ ...basis, heightCm: Number(height) }}
          editing passed={passed}
          weight={targetWeight} days={targetDays} onWeight={setTargetWeight} onDays={setTargetDays}
        />
        {error && <p role="alert" className="text-[15px] font-semibold text-red-600">{error}</p>}
        <div className="flex gap-2.5">
          <button type="button" onClick={() => setOpen(false)} className="pill-btn-outline">Cancel</button>
          <button type="submit" disabled={saving} className="pill-btn min-h-[52px]">{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Sheet>
  )
}

export function BodyClient({ logs, profile, today, memberName, visits, latestNoticeAt }: {
  logs: BodyLog[]; profile: BodyProfile | null; today: string; memberName: string; visits: VisitSummary; latestNoticeAt: string | null
}) {
  const router = useRouter()
  const [weight, setWeight] = useState('')
  const [tape, setTape] = useState<Tape>(EMPTY_TAPE)
  const [date, setDate] = useState(today)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [tab, setTab] = useState<'weight' | 'details'>('weight')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [logOpen, setLogOpen] = useState(false)

  const refresh = () => router.refresh()

  if (!profile || logs.length === 0) {
    return <Baseline profile={profile} today={today} memberName={memberName} latestNoticeAt={latestNoticeAt} onSaved={refresh} />
  }

  const monthlyDue = measurementsDue(logs, today)
  const weighDue = weighInDue(logs, today)
  const latestWeight = logs.find((l) => l.weightKg != null)?.weightKg ?? null
  const firstWeighed = logs.filter((l) => l.weightKg != null).pop()
  const previewBmi = weight.trim() !== '' && Number(weight) > 0 ? bmi(Number(weight), profile.heightCm) : null

  const setTapeField = (k: TapeKey, v: string) => {
    setTape((t) => ({ ...t, [k]: v }))
    setSaved(false)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSaved(false)
    const body: Record<string, unknown> = { logged_on: date || today, ...tapeBody(tape) }
    if (weight.trim() !== '') body.weight_kg = Number(weight)
    if (Object.keys(body).length === 1) {
      setError('Enter your weight or a measurement.')
      return
    }
    setSaving(true)
    try {
      await api.post('/api/member/body-logs', body)
      setWeight('')
      setTape(EMPTY_TAPE)
      setSaved(true)
      setLogOpen(false)
      refresh()
    } catch (err) {
      setError(errText(err, 'Could not save. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  async function remove(l: BodyLog) {
    if (!window.confirm(`Delete the entry for ${longDate(l.loggedOn)}?`)) return
    setError(null)
    setDeletingId(l.id)
    try {
      await api.delete(`/api/member/body-logs/${l.id}`)
      refresh()
    } catch (err) {
      setError(errText(err, 'Could not delete. Try again.'))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="page-wide">
      <MemberTopBar variant="root" title="Progress" memberName={memberName} actions={<NotificationBell latestAt={latestNoticeAt} />} />

      <MemberHero overlap>
        {/* From md the bars sit beside the title, so they do not stretch into wide blocks. */}
        <div className="md:grid md:grid-cols-2 md:grid-rows-[auto_auto] md:gap-x-5">
          <HeroTitle className="mt-0.5 md:self-end">{visits.last30} {visits.last30 === 1 ? 'visit' : 'visits'} in 30 days</HeroTitle>
          <HeroText className="mt-0.5 md:col-start-1">Days you came, week by week</HeroText>
          <div className="min-w-0 md:col-start-2 md:row-span-2 md:row-start-1">
            <VisitsCard weeks={visits.weeks} />
          </div>
        </div>
      </MemberHero>

      <MemberBody overlap className="md:grid md:grid-cols-2 md:items-start">
        <div className="flex min-w-0 flex-col gap-3.5">
        <GoalCard
          logs={logs} profile={profile} today={today} onSetTarget={() => setEditOpen(true)}
          onLog={() => { setSaved(false); setLogOpen(true) }}
        />

        <FadeIn delay={40}>
          <section className="tile p-[18px]">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-[19px] font-bold leading-[26px] tracking-[-0.01em] text-slate-900">Body weight</h2>
              {latestWeight != null && (
                <p className="text-[26px] font-semibold leading-[30px] tracking-[-0.02em] text-slate-900">
                  {fmtNum(latestWeight)} <span className="text-base font-medium tracking-normal text-slate-500">kg</span>
                </p>
              )}
            </div>
            <WeightChart logs={logs} />
          </section>
        </FadeIn>
        </div>

        <div className="flex min-w-0 flex-col gap-3.5">
        <TipsCard logs={logs} profile={profile} />

        <PlanCard logs={logs} profile={profile} today={today} />

        <ReportCard logs={logs} profile={profile} />

        <Disclosure title={`Entries (${logs.length})`}>
          <ul className="divide-y divide-surface-border">
            {logs.map((l) => {
              const extra = measurementText(l)
              return (
                <li key={l.id} className="flex min-h-[60px] items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[17px] font-semibold text-slate-900">
                      {l.weightKg != null ? `${fmtNum(l.weightKg)} kg` : 'Measurements'}
                      <span className="ml-2.5 inline-block text-[15px] font-normal text-slate-500">{mediumDate(l.loggedOn)}</span>
                    </p>
                    {extra && <p className="text-sm leading-[19px] text-slate-500">{extra}</p>}
                  </div>
                  <button
                    type="button" onClick={() => remove(l)} disabled={deletingId === l.id}
                    aria-label={`Delete entry for ${longDate(l.loggedOn)}`}
                    className="-mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-600 hover:text-red-600 disabled:opacity-60"
                  >
                    <Trash2 className="h-5 w-5" aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
        </Disclosure>

        <div className="tile">
          <LinkRow href="/m/progress/workouts" icon={Dumbbell} title="Workout history" />
        </div>
        </div>
      </MemberBody>

      <Sheet open={logOpen} onOpenChange={setLogOpen} title="Weekly weigh-in">
        <form onSubmit={save} className="space-y-4 pt-2" noValidate>
          {weighDue && <p className="text-[15px] font-semibold text-slate-900">Time for your weekly weigh-in</p>}
          <div role="tablist" aria-label="What to update" className="grid grid-cols-2 gap-1 rounded-full bg-slate-100 p-1">
            {([['weight', 'Weight'], ['details', 'Measurements']] as const).map(([key, label]) => (
              <button
                key={key} type="button" role="tab" aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={cn(
                  'relative min-h-[44px] min-w-0 rounded-full text-base transition-colors',
                  tab === key ? 'bg-emphasis font-bold text-emphasis-fg' : 'font-semibold text-slate-500',
                )}
              >
                {label}
                {key === 'details' && monthlyDue && tab !== 'details' && (
                  <span aria-label="Due this month" className="absolute right-2 top-2 h-2 w-2 rounded-full bg-emphasis" />
                )}
              </button>
            ))}
          </div>

          {tab === 'weight' ? (
            <>
              <Field label="Weight">
                <Unit unit="kg">
                  <input
                    type="number" inputMode="decimal" step="0.1" min="20" max="300"
                    value={weight} onChange={(e) => { setWeight(e.target.value); setSaved(false) }}
                    placeholder={latestWeight != null ? `Last: ${fmtNum(latestWeight)}` : undefined}
                    className={cn(numberInput, 'h-[72px] text-[34px] placeholder:text-2xl')}
                  />
                </Unit>
                {previewBmi != null && (
                  <span className="mt-1.5 block text-sm text-slate-500">BMI {fmtNum(previewBmi)}, {bmiCategory(previewBmi).toLowerCase()}</span>
                )}
              </Field>
              {monthlyDue && (
                <button
                  type="button" onClick={() => setTab('details')}
                  className="min-h-[48px] w-full rounded-[18px] border border-emphasis px-4 py-2 text-left text-[15px] font-semibold text-slate-900"
                >
                  Monthly check-in is due. Add your measurements
                </button>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-[15px] leading-[21px] text-slate-500">
                {monthlyDue ? 'Monthly check-in: ' : ''}Same time of day, same way each time. Fill in only what you measured.
              </p>
              <TapeFields value={tape} onChange={setTapeField} />
            </div>
          )}

          <Field label="Date">
            <input
              type="date" value={date} min={yearAgo(today)} max={today}
              onChange={(e) => setDate(e.target.value)}
              className="pill-field"
            />
          </Field>

          {error && <p role="alert" className="text-[15px] font-semibold text-red-600">{error}</p>}
          {saved && <p role="status" className="text-[15px] font-semibold text-emerald-600">Saved</p>}

          <button type="submit" disabled={saving} className="pill-btn">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </form>
      </Sheet>

      <EditProfile
        key={`${profile.heightCm}-${profile.goal}-${profile.targetWeightKg}-${profile.targetDate}`}
        profile={profile} today={today} open={editOpen} setOpen={setEditOpen} onDone={refresh}
        basis={{
          startWeightKg: firstWeighed?.weightKg ?? 0, startDate: firstWeighed?.loggedOn ?? today,
          currentWeightKg: latestWeight ?? 0,
        }}
      />
    </div>
  )
}
