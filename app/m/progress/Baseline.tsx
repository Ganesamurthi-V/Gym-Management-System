'use client'

import { useState } from 'react'
import { BarChart3, ChevronLeft } from 'lucide-react'
import { api } from '@/lib/api/client'
import { cn } from '@/lib/utils'
import { FadeIn } from '@/components/ui/motion'
import { NotificationBell } from '@/components/member/NotificationBell'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { DialRing } from '@/components/member/DialRing'
import type { BodyGoal, BodyProfile } from '@/types/progress'
import {
  EMPTY_TAPE, Field, GoalPicker, TAPE, TargetFields, Unit, errText, numberInput, tapeBody, targetBody,
  type Tape, type TapeKey,
} from './fields'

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
export function Baseline({ profile, today, memberName, latestNoticeAt, onSaved }: {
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
            <div className="animate-draw-right h-full rounded-full bg-hero-silver transition-all duration-500 ease-[var(--ease-soft)]" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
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

