'use client'

import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { fmtNum, shortDate } from '@/lib/progress/chart'
import { weightSeries, type LogValues } from '@/lib/progress/overview'
import { bmi } from '@/lib/progress/report'
import { Sheet } from '@/components/ui/motion'
import { PROGRESS_LIMITS, type BodyLog } from '@/types/progress'
import { DateRow, errText, toNumber } from './fields'

/** Where the step buttons start when there is no earlier weight. */
const STEP_FROM = 60

const stepButton =
  'flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-900 transition-transform active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis'

interface FormProps {
  logs: BodyLog[]
  heightCm: number
  today: string
  saving: boolean
  onSave: (date: string, values: LogValues) => Promise<void>
}

function LogWeightForm({ logs, heightCm, today, saving, onSave }: FormProps) {
  const series = weightSeries(logs)
  const last = series[series.length - 1]
  const [value, setValue] = useState(last ? fmtNum(last.value) : '')
  const [date, setDate] = useState(today)
  const [error, setError] = useState<string | null>(null)

  const { weightMin: min, weightMax: max } = PROGRESS_LIMITS
  const n = toNumber(value)
  const valid = n >= min && n <= max

  const notes: string[] = []
  if (valid && last) {
    const diff = Math.round((n - last.value) * 10) / 10
    notes.push(
      diff === 0
        ? `Same as last time, ${shortDate(last.date)}`
        : `${fmtNum(Math.abs(diff))} kg ${diff < 0 ? 'less' : 'more'} than on ${shortDate(last.date)}`,
    )
  }
  if (valid) notes.push(`BMI ${fmtNum(bmi(n, heightCm))}`)

  function step(by: number) {
    const from = Number.isFinite(n) ? n : STEP_FROM
    setValue(fmtNum(Math.min(max, Math.max(min, from + by))))
    setError(null)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) {
      setError(`Enter a weight from ${min} to ${max} kg.`)
      return
    }
    setError(null)
    try {
      await onSave(date || today, { weight_kg: n })
    } catch (err) {
      setError(errText(err, 'Could not save. Try again.'))
    }
  }

  return (
    <form onSubmit={submit} className="pt-4" noValidate>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => step(-0.1)} aria-label="0.1 kg less" className={stepButton}>
          <Minus aria-hidden="true" className="h-6 w-6" />
        </button>
        <label className="flex min-w-0 items-baseline justify-center gap-1.5">
          <input
            type="text" inputMode="decimal" autoComplete="off" aria-label="Weight in kg" placeholder="0"
            value={value} onChange={(e) => { setValue(e.target.value); setError(null) }}
            // As wide as the number, so it stays centred between the buttons.
            style={{ width: `${Math.max(3, value.length) * 0.52 + 0.1}em` }}
            className="min-w-0 rounded-2xl bg-transparent text-right text-[44px] font-semibold leading-[66px] tracking-[-0.03em] text-slate-900 placeholder:text-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-emphasis xs:text-[60px]"
          />
          <span aria-hidden="true" className="text-xl font-medium text-slate-500">kg</span>
        </label>
        <button type="button" onClick={() => step(0.1)} aria-label="0.1 kg more" className={stepButton}>
          <Plus aria-hidden="true" className="h-6 w-6" />
        </button>
      </div>
      <p aria-live="polite" className="mt-2.5 min-h-[20px] text-center text-[15px] leading-5 text-slate-500">{notes.join(', ')}</p>

      <div className="mt-4">
        <DateRow date={date} today={today} onChange={setDate} />
      </div>
      {error && <p role="alert" className="animate-soft-fade mt-3 text-[15px] font-semibold text-red-600">{error}</p>}
      <button type="submit" disabled={saving} className="pill-btn mt-6">{saving ? 'Saving…' : 'Save'}</button>
    </form>
  )
}

/** `formKey` changes on every opening, so the form starts again from the latest weight. */
export function LogWeightSheet({ open, onOpenChange, formKey, ...form }: FormProps & {
  open: boolean; onOpenChange: (open: boolean) => void; formKey: number
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Log weight">
      <LogWeightForm key={formKey} {...form} />
    </Sheet>
  )
}
