'use client'

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import posthog from 'posthog-js'
import {
  Sparkles,
  Plus, Trash2, X
} from 'lucide-react'
import usePlacesAutocomplete from 'use-places-autocomplete'
import { WelcomeTransition } from '@/components/ui/WelcomeTransition'
import { AsciiBackdrop } from '@/components/ui/AsciiBackdrop'
import { HEARD_FROM_OPTIONS, MAIN_GOAL_OPTIONS } from '@/lib/onboarding/survey'
import Stepper, { Step } from '@/components/ui/Stepper'

// --- Types --------------------------------------------------------------------

interface MembershipPlan {
  planName: string
  category: 'strength' | 'cardio' | 'both'
  duration: 'monthly' | 'quarterly' | 'annual' | 'custom'
  price: number
  joiningFee: number
  hasDiscount: boolean
  discountPercent: number
  hasFreezeOption: boolean
  customDurationMonths?: number
}

interface GymDetailsData {
  gymName: string
  gymType: string
  address: string
  openingYear: number
  city: string
}

interface SurveyData {
  heardFrom: string
  mainGoal: string
}

/**
 * Business Metrics, Operations, Marketing and AI Personalization used to sit between these
 * two and the payment step. All four are gone, along with their types, state, step
 * components and the copy that described them.
 *
 * They were safe to remove because nothing consumed them. Every field went into the
 * `gyms.onboarding_data` JSONB and stopped there — a repo-wide search for the keys
 * (`operations`, `marketing`, `aiPersonalization`, and the individual fields: openTime,
 * workingDays, attendanceMethod, leadSources, reminderDaysBefore, biggestChallenge, and the
 * rest) found no reader outside this file. The sidebar tips claimed otherwise, promising that
 * Operations "controls automated booking schedules and check-in window logic" and Marketing
 * "initialize[s] automated WhatsApp & payment reminder schedules". Neither was true; no code
 * read either. That is four screens of questions asked of every new gym owner for data that
 * was written once and never looked at again.
 *
 * `plans` stays because it is genuinely read — app/owner/members/new reads
 * onboarding_data.plans when adding a member. The tour system also nests under a `tour` key
 * in the same blob and is untouched by this.
 */
interface OnboardingData {
  gymDetails: GymDetailsData
  plans: MembershipPlan[]
  survey: SurveyData
}

// --- Constants ----------------------------------------------------------------

const STORAGE_KEY = 'gymflow_onboarding'

const DEFAULT_PLANS: MembershipPlan[] = [
  { planName: 'Monthly', category: 'both', duration: 'monthly', price: 1500, joiningFee: 0, hasDiscount: false, discountPercent: 0, hasFreezeOption: false, customDurationMonths: 1 },
  { planName: 'Quarterly', category: 'both', duration: 'quarterly', price: 4000, joiningFee: 0, hasDiscount: false, discountPercent: 0, hasFreezeOption: false, customDurationMonths: 3 },
  { planName: 'Annual', category: 'both', duration: 'annual', price: 10000, joiningFee: 0, hasDiscount: false, discountPercent: 0, hasFreezeOption: false, customDurationMonths: 12 },
]

const DEFAULT_DATA: OnboardingData = {
  gymDetails: {
    gymName: '',
    gymType: 'Gym',
    address: '',
    openingYear: new Date().getFullYear(),
    city: '',
  },
  plans: DEFAULT_PLANS,
  survey: { heardFrom: '', mainGoal: '' },
}

const TIPS = [
  'Fill in your basic gym info. This helps us customize default membership packages and tax records.',
  'Define plans you sell to members. You can customize discounts, admission/joining charges, and freeze options.',
  'Both questions are optional. You can set up UPI payments any time from Account, under Integrations.',
]

const STEPS = [
  { title: 'Gym Details', subtitle: 'Tell us about your gym', required: true },
  { title: 'Membership Plans', subtitle: 'Set up your pricing', required: false },
  { title: 'About You', subtitle: 'Help us serve you better', required: false },
]

/**
 * Index of the last step, derived rather than written as a literal.
 *
 * The removal turned up how fragile the literal was: `6` appeared in handleNext, handleSkip,
 * the Skip button's visibility test and the Next/Complete switch, and `7` appeared again in
 * the progress percentage. Five places encoding the same fact, any one of which would have
 * silently stranded the wizard — miss the percentage and the bar never fills; miss the
 * Next/Complete switch and the last step has no way to submit.
 */
const LAST_STEP = STEPS.length - 1
const COMPLETE_TIMEOUT_MS = 20_000

interface OnboardingApiResponse {
  success?: boolean
  error?: {
    code?: string
    message?: string
    retryable?: boolean
  }
  data?: { gymId?: string | null }
}

/**
 * Validate the only required setup step before letting the owner leave it, then repeat the
 * same check before the final request in case an old or hand-edited localStorage draft was
 * restored. Server validation remains authoritative; this is for immediate, useful feedback.
 */
function validateGymDetails(details: GymDetailsData): string | null {
  if (details.gymName.trim().length < 2) {
    return 'Enter a gym name with at least 2 characters.'
  }
  const latestOpeningYear = new Date().getFullYear() + 1
  if (!Number.isInteger(details.openingYear) || details.openingYear < 1900 || details.openingYear > latestOpeningYear) {
    return `Opening year must be between 1900 and ${latestOpeningYear}.`
  }
  return null
}

/**
 * Client-owned copy for operational failures. The API provides messages too, but database
 * and internal codes deliberately map to fixed text here so a future server regression can
 * never put a Supabase/Postgres message back into the page.
 */
function onboardingErrorMessage(response: Response, payload: OnboardingApiResponse | null): string {
  const code = payload?.error?.code

  if (code === 'VALIDATION_ERROR') {
    const message = payload?.error?.message
    return typeof message === 'string' && message.length <= 240
      ? message
      : 'Some setup details are invalid. Review Gym Details and try again.'
  }
  if (code === 'UNAUTHORIZED' || response.status === 401) {
    return 'Your session has expired. Sign in again, then return to setup—your details are saved on this device.'
  }
  if (code === 'RATE_LIMITED' || response.status === 429) {
    return 'Too many setup attempts. Wait a minute, then try again.'
  }
  if (code === 'GYM_NOT_FOUND' || response.status === 404) {
    return 'We could not find this gym on your account. Refresh the page and try again.'
  }
  if (code === 'PLAN_SYNC_ERROR') {
    return 'Your gym details were saved, but membership prices did not sync. Please try again.'
  }
  if (response.status >= 500) {
    return 'We could not save your setup right now. Your details are safe on this device—please try again.'
  }
  return 'We could not complete your setup. Review your details and try again.'
}

// --- Props --------------------------------------------------------------------

interface OnboardingWizardProps {
  gymId: string | null
  gymName: string
}

// --- Component ----------------------------------------------------------------

export function OnboardingWizard({ gymId, gymName }: OnboardingWizardProps) {
  const [currentStep, setCurrentStep] = useState(0)
  const [data, setData] = useState<OnboardingData>(() => {
    const base = { ...DEFAULT_DATA }
    if (gymName) base.gymDetails.gymName = gymName
    return base
  })
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState('')
  const [draftReady, setDraftReady] = useState(false)

  const scrollRef = useRef<HTMLDivElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const submittingRef = useRef(false)

  // Onboarding is always light, whatever the stored theme. The class is lifted before paint and
  // put back on leaving, so the saved preference itself is never touched.
  useLayoutEffect(() => {
    const root = document.documentElement
    if (!root.classList.contains('dark')) return
    root.classList.remove('dark')
    root.style.colorScheme = 'light'
    return () => {
      root.classList.add('dark')
      root.style.colorScheme = 'dark'
    }
  }, [])

  // Restore from localStorage before autosaving. The ready flag prevents the initial
  // default render from overwriting a saved draft before this effect can restore it.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        /*
          Only the two surviving sections are restored. A draft saved before the four steps
          were removed will still have their keys in localStorage; picking just what is named
          here drops them, so a half-finished old draft cannot reintroduce fields that no
          longer have a type, a form or a reader.
        */
        const parsed = JSON.parse(saved) as Partial<OnboardingData>
        setData(prev => ({
          gymDetails: { ...prev.gymDetails, ...parsed.gymDetails },
          plans: parsed.plans ?? prev.plans,
          survey: { ...prev.survey, ...parsed.survey },
        }))
      }
    } catch {
      // A corrupt draft cannot be restored. Remove it so later valid edits can be saved.
      // If storage itself is blocked, removeItem will throw for the same reason getItem did;
      // this effect must not take the onboarding page down with it.
      try {
        localStorage.removeItem(STORAGE_KEY)
      } catch {
        // Storage is unavailable; the API still owns durable persistence.
      }
    } finally {
      setDraftReady(true)
    }
  }, [])

  // Keep the draft until the server confirms success. This used to
  // autosave on the initial render and had a separate "clear on unmount" effect whose
  // cleanup also ran whenever `submitting` changed. Starting a request therefore erased
  // the very draft the error message claimed was safe. Success is the only removal site.
  useEffect(() => {
    if (!draftReady || success) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
    } catch {
      // Storage may be disabled or full. Submission still works; the API owns persistence.
    }
  }, [data, draftReady, success])

  useEffect(() => {
    if (!error) return
    // Let React commit the alert before moving focus. Screen-reader users hear the new
    // message immediately, and keyboard users land where recovery guidance is shown.
    const frame = requestAnimationFrame(() => errorRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [error])

  const updateGymDetails = useCallback((patch: Partial<GymDetailsData>) => {
    setError('')
    setData(prev => ({ ...prev, gymDetails: { ...prev.gymDetails, ...patch } }))
  }, [])

  const updatePlan = useCallback((index: number, patch: Partial<MembershipPlan>) => {
    setError('')
    setData(prev => {
      const plans = [...prev.plans]
      plans[index] = { ...plans[index], ...patch }
      return { ...prev, plans }
    })
  }, [])

  const updateSurvey = useCallback((patch: Partial<SurveyData>) => {
    setError('')
    setData(prev => ({ ...prev, survey: { ...prev.survey, ...patch } }))
  }, [])

  const addPlan = useCallback(() => {
    setError('')
    setData(prev => ({
      ...prev,
      plans: [...prev.plans, { planName: '', category: 'both', duration: 'monthly', price: 0, joiningFee: 0, hasDiscount: false, discountPercent: 0, hasFreezeOption: false, customDurationMonths: 1 }],
    }))
  }, [])

  const removePlan = useCallback((index: number) => {
    setError('')
    setData(prev => ({ ...prev, plans: prev.plans.filter((_, i) => i !== index) }))
  }, [])

  // Single gate for every way of moving (Continue and the step indicators): leaving Gym Details
  // forwards requires it to be valid.
  const goToStep = (nextStep: number) => {
    if (currentStep === 0 && nextStep > 0) {
      const validationError = validateGymDetails(data.gymDetails)
      if (validationError) {
        setError(validationError)
        return
      }
    }
    setError('')
    setCurrentStep(nextStep)
  }

  const handleComplete = async () => {
    if (submittingRef.current) return

    // Repeat client validation here because a legacy or hand-edited localStorage draft can
    // bypass the first-step Next button. Bring the owner back to the field that needs work.
    const validationError = validateGymDetails(data.gymDetails)
    if (validationError) {
      setCurrentStep(0)
      setError(validationError)
      scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    submittingRef.current = true
    setSubmitting(true)
    setError('')

    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), COMPLETE_TIMEOUT_MS)

    try {
      const res = await fetch('/api/onboarding/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        signal: controller.signal,
        body: JSON.stringify({
          gymId,
          gymName: data.gymDetails.gymName,
          gymType: data.gymDetails.gymType,
          address: data.gymDetails.address,
          openingYear: data.gymDetails.openingYear,
          city: data.gymDetails.city,
          plans: data.plans,
          ...data.survey,
        }),
      })

      /*
        Do not assume an error response is JSON. A proxy, platform outage or middleware crash
        can return HTML or an empty body; calling res.json() used to throw and mislabel those
        cases as a network error. Parse defensively, then map by status/code below.
      */
      let payload: OnboardingApiResponse | null = null
      const responseText = await res.text()
      if (responseText) {
        try {
          payload = JSON.parse(responseText) as OnboardingApiResponse
        } catch {
          // The fixed client copy below is safer and more useful than showing an HTML body.
        }
      }

      if (!res.ok || !payload?.success) {
        setError(onboardingErrorMessage(res, payload))
        return
      }

      try {
        localStorage.removeItem(STORAGE_KEY)
      } catch {
        // Server persistence succeeded. A blocked storage API must not turn success into error.
      }
      posthog.capture('onboarding_completed', {
        gym_type: data.gymDetails.gymType,
        plan_count: data.plans.length,
        heard_from: data.survey.heardFrom,
        main_goal: data.survey.mainGoal,
      })
      setSuccess(true)

      // `?tour=welcome` starts the guided tour on arrival. Passing it explicitly makes the
      // first run deterministic rather than depending on onboarding_data being reread first.
      // Full navigation, not router.push: the shell's gym row (onboarding_completed) was read before
      // this save, and a soft push would let the shell guard bounce back here on that stale row.
      setTimeout(() => { window.location.assign('/owner/dashboard?tour=welcome') }, 2800)
    } catch (requestError: unknown) {
      if (requestError instanceof DOMException && requestError.name === 'AbortError') {
        setError('Saving is taking longer than expected. Your details are safe on this device—please try again.')
      } else {
        setError('We could not reach the server. Check your internet connection and try again—your details are saved on this device.')
      }
    } finally {
      window.clearTimeout(timeout)
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  if (success) {
    return (
      <WelcomeTransition
        title={
          /* Greeting at the neutral-700 floor, brand name at neutral-950 — the brand-blue
             gradient this used to carry was the last coloured text on the screen, and the
             emphasis works on weight and ink instead. Matches the default headline that
             WelcomeTransition renders when no title is passed. */
          <>
            <span className="block text-neutral-700">Welcome to</span>
            <span className="block text-neutral-950">gymflow</span>
          </>
        }
        subtitle="Setup complete! Taking you to your new dashboard..."
      />
    )
  }

  const stepContent = [
    <StepGymDetails key="details" data={data.gymDetails} onChange={updateGymDetails} />,
    <StepMembershipPlans key="plans" plans={data.plans} onUpdate={updatePlan} onAdd={addPlan} onRemove={removePlan} />,
    <StepAboutYou key="about" data={data.survey} onChange={updateSurvey} />,
  ]

  return (
    <div ref={scrollRef} className="fixed inset-0 z-50 overflow-y-auto bg-surface-secondary">
      {/* Character grid in dark ink on the light page. It does not mount below 768px. */}
      <AsciiBackdrop
        className="pointer-events-none fixed inset-0 opacity-[0.12]"
        color="#000000"
        colorTint="#a3a3a3"
        scale={4}
        intensity={1.099}
        contrast={2.501}
      />

      <div className="relative flex min-h-full flex-col items-center justify-center gap-4 px-3 py-6">
        <div className="flex items-center gap-2.5">
          <img src="/favicon-192.png" alt="Gymflow Logo" className="w-9 h-9 object-contain rounded-full" />
          <span className="text-slate-900 font-bold text-xl tracking-tight">gymflow</span>
        </div>

        <Stepper
          theme="light"
          accentColor="#2563EB"
          width={672}
          // White panel, so it stands off the tinted page behind it.
          style={{ '--stepper-frame': '#ffffff', '--stepper-frame-shadow': '0 24px 60px -12px rgba(0, 0, 0, 0.28), 0 8px 24px -8px rgba(0, 0, 0, 0.18)' } as React.CSSProperties}
          linear
          step={currentStep + 1}
          onStepChange={n => goToStep(n - 1)}
          nextButtonText="Continue"
          completeButtonText={submitting ? 'Saving...' : 'Complete Setup'}
          nextButtonProps={{
            disabled: submitting,
            'aria-busy': submitting,
            // The Stepper would move to its own "completed" pane on the last step; setup is only
            // complete once the server says so, so that click is handled here instead.
            onClick: event => {
              if (currentStep < LAST_STEP) return
              event.preventDefault()
              void handleComplete()
            },
          }}
        >
          {STEPS.map((s, i) => (
            <Step key={s.title} title={s.title}>
              <div className="mb-3">
                <h1 className="text-lg font-bold text-slate-900 leading-tight">{s.title}</h1>
                <p className="text-sm text-slate-500">{s.required ? s.subtitle : `${s.subtitle} (optional)`}</p>
              </div>
              {stepContent[i]}
              <div className="mt-3 flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50 p-3">
                <Sparkles className="mt-0.5 h-4 w-4 flex-shrink-0 text-brand-600" aria-hidden="true" />
                <p className="text-xs leading-relaxed text-slate-700">{TIPS[i]}</p>
              </div>
              {error && i === currentStep && (
                <div
                  ref={errorRef}
                  role="alert"
                  tabIndex={-1}
                  className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2"
                >
                  <X className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}
            </Step>
          ))}
        </Stepper>
      </div>
    </div>
  )
}

// --- Step 1: Gym Details ------------------------------------------------------

function StepGymDetails({ data, onChange }: { data: GymDetailsData; onChange: (p: Partial<GymDetailsData>) => void }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-1.5">
            Gym Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            value={data.gymName}
            onChange={e => onChange({ gymName: e.target.value })}
            className="input-field py-2 focus:ring-brand-500/40 focus:border-brand-500"
            placeholder="e.g. Iron Paradise Gym"
            required
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-1.5">Gym Type</label>
          <select
            value={data.gymType}
            onChange={e => onChange({ gymType: e.target.value })}
            className="input-field py-2 focus:ring-brand-500/40 focus:border-brand-500"
          >
            {['Gym', 'Fitness Center', 'CrossFit', 'Yoga Studio', 'Martial Arts', 'Other'].map(t => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3 md:col-span-2">
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">City</label>
            <CityAutocomplete
              value={data.city}
              onChange={(val) => onChange({ city: val })}
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">Opening Year</label>
            <input
              type="number"
              min={1950}
              max={new Date().getFullYear()}
              value={data.openingYear}
              onChange={e => onChange({ openingYear: parseInt(e.target.value) || new Date().getFullYear() })}
              className="input-field py-2 focus:ring-brand-500/40 focus:border-brand-500"
            />
          </div>
        </div>

        <div className="md:col-span-2">
          <label className="block text-sm font-semibold text-slate-700 mb-1.5">Address</label>
          <textarea
            value={data.address}
            onChange={e => onChange({ address: e.target.value })}
            className="input-field resize-none focus:ring-brand-500/40 focus:border-brand-500"
            rows={2}
            placeholder="Full gym address..."
          />
        </div>
      </div>
    </div>
  )
}

function CityAutocomplete({ value, onChange }: { value: string; onChange: (val: string) => void }) {
  const [isLoaded, setIsLoaded] = useState(false)

  useEffect(() => {
    if ((window as any).google?.maps?.places) {
      setIsLoaded(true)
      return
    }
    
    // Check if script is already injected by another component
    if (document.querySelector('script[src*="maps.googleapis.com"]')) {
      const checkInterval = setInterval(() => {
        if ((window as any).google?.maps?.places) {
          setIsLoaded(true)
          clearInterval(checkInterval)
        }
      }, 100)
      return () => clearInterval(checkInterval)
    }

    const script = document.createElement('script')
    script.src = `https://maps.googleapis.com/maps/api/js?key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''}&libraries=places`
    script.async = true
    script.defer = true
    script.onload = () => setIsLoaded(true)
    document.head.appendChild(script)
  }, [])

  if (!isLoaded) {
    return (
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="input-field py-2"
        placeholder="e.g. Chennai"
      />
    )
  }

  return <CityAutocompleteInner value={value} onChange={onChange} />
}

function CityAutocompleteInner({ value, onChange }: { value: string; onChange: (val: string) => void }) {
  const {
    ready,
    value: inputValue,
    suggestions: { status, data },
    setValue,
    clearSuggestions,
  } = usePlacesAutocomplete({
    requestOptions: {
      types: ['(cities)'],
    },
    defaultValue: value,
    debounce: 300,
  })

  const handleInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    setValue(e.target.value)
    onChange(e.target.value)
  }

  const handleSelect = (description: string) => () => {
    setValue(description, false)
    clearSuggestions()
    onChange(description)
  }

  return (
    <div className="relative">
      <input
        type="text"
        value={inputValue}
        onChange={handleInput}
        disabled={!ready}
        className="input-field py-2"
        placeholder="e.g. Chennai"
      />
      {status === 'OK' && (
        <ul className="absolute z-10 w-full bg-surface mt-1 rounded-xl shadow-lg border border-slate-200 overflow-hidden max-h-60 overflow-y-auto">
          {data.map(({ place_id, description }) => (
            <li
              key={place_id}
              onClick={handleSelect(description)}
              className="px-4 py-2 text-sm text-slate-700 hover:bg-brand-50 hover:text-brand-700 cursor-pointer transition-colors"
            >
              {description}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// --- Step 2: Membership Plans -------------------------------------------------

function StepMembershipPlans({
  plans,
  onUpdate,
  onAdd,
  onRemove,
}: {
  plans: MembershipPlan[]
  onUpdate: (i: number, p: Partial<MembershipPlan>) => void
  onAdd: () => void
  onRemove: (i: number) => void
}) {
  return (
    <div className="space-y-3">
      {plans.map((plan, i) => (
        <div key={i} className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">Plan {i + 1}</span>
            {plans.length > 1 && (
              <button
                onClick={() => onRemove(i)}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-red-400 hover:bg-red-50 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Plan Name</label>
              <input
                type="text"
                value={plan.planName}
                onChange={e => onUpdate(i, { planName: e.target.value })}
                className="input-field"
                placeholder="e.g. Monthly"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
              <select
                value={plan.category || 'both'}
                onChange={e => onUpdate(i, { category: e.target.value as MembershipPlan['category'] })}
                className="input-field"
              >
                <option value="both">Strength + Cardio</option>
                <option value="strength">Strength</option>
                <option value="cardio">Cardio</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Duration</label>
              <div className="flex gap-2">
                <select
                  value={plan.duration}
                  onChange={e => onUpdate(i, { duration: e.target.value as MembershipPlan['duration'] })}
                  className="input-field"
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annual</option>
                  <option value="custom">Custom</option>
                </select>
                {plan.duration === 'custom' && (
                  <input
                    type="number"
                    min={1}
                    value={plan.customDurationMonths || ''}
                    onChange={e => {
                      const val = parseInt(e.target.value);
                      onUpdate(i, { customDurationMonths: isNaN(val) ? undefined : val });
                    }}
                    className="input-field w-20 px-2 text-center"
                    placeholder="Mos"
                    title="Number of months"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Price (?)</label>
              <input
                type="number"
                min={0}
                value={plan.price === 0 ? '' : plan.price}
                onChange={e => onUpdate(i, { price: parseInt(e.target.value) || 0 })}
                className="input-field"
                placeholder="0"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Joining Fee (?)</label>
              <input
                type="number"
                min={0}
                value={plan.joiningFee === 0 ? '' : plan.joiningFee}
                onChange={e => onUpdate(i, { joiningFee: parseInt(e.target.value) || 0 })}
                className="input-field"
                placeholder="0"
              />
            </div>
          </div>

          <div className="flex items-center gap-4 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={plan.hasDiscount}
                onChange={e => onUpdate(i, { hasDiscount: e.target.checked })}
                className="w-4 h-4 rounded accent-brand-500"
              />
              <span className="text-xs text-slate-600">Has Discount</span>
            </label>
            {plan.hasDiscount && (
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={plan.discountPercent}
                  onChange={e => onUpdate(i, { discountPercent: parseInt(e.target.value) || 0 })}
                  className="input-field w-20 text-center"
                  placeholder="0"
                />
                <span className="text-xs text-slate-500">%</span>
              </div>
            )}
            <label className="flex items-center gap-2 cursor-pointer ml-auto">
              <input
                type="checkbox"
                checked={plan.hasFreezeOption}
                onChange={e => onUpdate(i, { hasFreezeOption: e.target.checked })}
                className="w-4 h-4 rounded accent-brand-500"
              />
              <span className="text-xs text-slate-600">Freeze Option</span>
            </label>
          </div>
        </div>
      ))}

      <button
        onClick={onAdd}
        className="btn-secondary"
      >
        <Plus className="w-4 h-4" />
        Add Plan
      </button>
    </div>
  )
}

// Logos from svgl.app, self-hosted so the CSP needs no extra image host.
const BRAND_ICONS: Record<string, string> = {
  Instagram: '/brands/instagram.svg',
  Facebook: '/brands/facebook.svg',
  YouTube: '/brands/youtube.svg',
  WhatsApp: '/brands/whatsapp.svg',
  'Google search': '/brands/google.svg',
}

// --- Step 3: About You --------------------------------------------------------

function StepAboutYou({ data, onChange }: { data: SurveyData; onChange: (p: Partial<SurveyData>) => void }) {
  const questions = [
    { key: 'heardFrom', label: 'Where did you hear about us?', options: HEARD_FROM_OPTIONS },
    { key: 'mainGoal', label: 'What do you want help with most?', options: MAIN_GOAL_OPTIONS },
  ] as const

  return (
    <div className="space-y-5">
      {questions.map(q => (
        <fieldset key={q.key}>
          <legend className="mb-2 text-sm font-semibold text-slate-700">{q.label}</legend>
          <div className="flex flex-wrap gap-2">
            {q.options.map(option => {
              const selected = data[q.key] === option
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChange({ [q.key]: selected ? '' : option })}
                  className={
                    'inline-flex items-center gap-2 ' + (selected
                      ? 'rounded-full border border-brand-500 bg-brand-500 px-3.5 py-2 text-sm font-medium text-white'
                      : 'rounded-full border border-surface-border bg-surface px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-brand-400')
                  }
                >
                  {BRAND_ICONS[option] && (
                    // White plate so a blue logo stays visible on the selected (blue) chip.
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
                      <img src={BRAND_ICONS[option]} alt="" className="h-4 w-4 object-contain" />
                    </span>
                  )}
                  {option}
                </button>
              )
            })}
          </div>
        </fieldset>
      ))}
    </div>
  )
}
