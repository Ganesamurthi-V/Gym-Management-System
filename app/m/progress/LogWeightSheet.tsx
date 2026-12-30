'use client'

import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { fmtNum, shortDate } from '@/lib/progress/chart'
import { metricSeries, type LogValues } from '@/lib/progress/overview'
import { bmi } from '@/lib/progress/report'
import { Sheet } from '@/components/ui/motion'
import { PROGRESS_LIMITS, type BodyLog, type BodyProfile } from '@/types/progress'
import { DateRow, errText, toNumber } from './fields'

/** The things this sheet can log, one at a time. */
export const LOGGABLE = {
  weight: 'weight', waist: 'waist', hips: 'hips', chest: 'chest', arm: 'upper arm', thigh: 'thigh',
} as const
export type Loggable = keyof typeof LOGGABLE

/** Where the step buttons start when there is no earlier value: kg for weight, cm for the rest. */
const STEP_FROM: Record<Loggable, number> = { weight: 60, waist: 80, hips: 95, chest: 95, arm: 30, thigh: 50 }

const stepButton =
  'flex h-[60px] w-[60px] shrink-0 touch-manipulation select-none items-center justify-center rounded-full bg-slate-100 text-slate-900 transition-transform active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis'

interface FormProps {
  measure: Loggable
  logs: BodyLog[]
  profile: BodyProfile
  today: string
  saving: boolean
  onSave: (date: string, values: LogValues) => Promise<void>
  onCancel: () => void
}

function LogWeightForm({ measure, logs, profile, today, saving, onSave, onCancel }: FormProps) {
  const series = metricSeries(logs, profile, measure)
  const last = series[series.length - 1]
  const [value, setValue] = useState(last ? fmtNum(last.value) : '')
  const [date, setDate] = useState(today)
  const [error, setError] = useState<string | null>(null)

  const isWeight = measure === 'weight'
  const unit = isWeight ? 'kg' : 'cm'
  // A tape is read to the half centimetre, a scale to 100 g.
  const by = isWeight ? 0.1 : 0.5
  const min = isWeight ? PROGRESS_LIMITS.weightMin : PROGRESS_LIMITS.lengthMin
  const max = isWeight ? PROGRESS_LIMITS.weightMax : PROGRESS_LIMITS.lengthMax
  const n = toNumber(value)
  const valid = n >= min && n <= max

  const notes: string[] = []
  // The entry before the chosen date: saving replaces one on the same day.
  const before = series.filter((p) => p.date < (date || today)).at(-1)
  if (valid && before) {
    const diff = Math.round((n - before.value) * 10) / 10
    notes.push(
      diff === 0
        ? `Same as last time, ${shortDate(before.date)}`
        : `${fmtNum(Math.abs(diff))} ${unit} ${diff < 0 ? 'less' : 'more'} than on ${shortDate(before.date)}`,
    )
  }
  if (valid && isWeight) notes.push(`BMI ${fmtNum(bmi(n, profile.heightCm))}`)

  function step(by: number) {
    // From the latest value, not this render's, so quick taps are all counted.
    setValue((v) => {
      const from = toNumber(v)
      return fmtNum(Math.min(max, Math.max(min, (Number.isFinite(from) ? from : STEP_FROM[measure]) + by)))
    })
    setError(null)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) {
      setError(`Enter a number from ${min} to ${max} ${unit}.`)
      return
    }
    setError(null)
    try {
      await onSave(date || today, isWeight ? { weight_kg: n } : { [`${measure}_cm`]: n })
    } catch (err) {
      setError(errText(err, 'Could not save. Try again.'))
    }
  }

  return (
    <form onSubmit={submit} className="pt-4" noValidate>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => step(-by)} aria-label={`${by} ${unit} less`} className={stepButton}>
          <Minus aria-hidden="true" className="h-6 w-6" />
        </button>
        <label className="flex min-w-0 items-baseline justify-center gap-1.5">
          <input
            type="text" inputMode="decimal" autoComplete="off" aria-label={`${LOGGABLE[measure][0].toUpperCase()}${LOGGABLE[measure].slice(1)} in ${unit}`} placeholder="0"
            value={value} onChange={(e) => { setValue(e.target.value); setError(null) }}
            // As wide as the number, so it stays centred between the buttons.
            style={{ width: `${Math.max(3, value.length) * 0.52 + 0.1}em` }}
            className="min-w-0 rounded-2xl bg-transparent text-right text-[44px] font-bold leading-[66px] tracking-[-0.03em] text-slate-900 placeholder:text-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-emphasis xs:text-[60px]"
          />
          <span aria-hidden="true" className="text-xl font-medium text-slate-500">{unit}</span>
        </label>
        <button type="button" onClick={() => step(by)} aria-label={`${by} ${unit} more`} className={stepButton}>
          <Plus aria-hidden="true" className="h-6 w-6" />
        </button>
      </div>
      <p aria-live="polite" className="mt-2.5 min-h-[20px] text-center text-[15px] leading-5 text-slate-500">{notes.join(', ')}</p>

      <div className="mt-4">
        <DateRow date={date} today={today} onChange={setDate} />
      </div>
      {error && <p role="alert" className="animate-soft-fade mt-3 text-[15px] font-semibold text-red-600">{error}</p>}
      <button type="submit" disabled={saving} className="pill-btn mt-4">{saving ? 'Saving…' : 'Save'}</button>
      <button
        type="button" onClick={onCancel}
        className="mt-1 min-h-[48px] w-full text-base font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis"
      >
        Cancel
      </button>
    </form>
  )
}

/** `formKey` changes on every opening, so the form starts again from the latest value. */
export function LogWeightSheet({ open, onOpenChange, formKey, ...form }: Omit<FormProps, 'onCancel'> & {
  open: boolean; onOpenChange: (open: boolean) => void; formKey: number
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={`Log ${LOGGABLE[form.measure]}`}>
      <LogWeightForm key={formKey} {...form} onCancel={() => onOpenChange(false)} />
    </Sheet>
  )
}
