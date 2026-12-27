'use client'

import { useState } from 'react'
import { fmtNum } from '@/lib/progress/chart'
import type { LogValues } from '@/lib/progress/overview'
import { Sheet } from '@/components/ui/motion'
import { PROGRESS_LIMITS, type BodyLog } from '@/types/progress'
import { DateRow, EMPTY_TAPE, TAPE, errText, toNumber, type Tape, type TapeKey } from './fields'

const LOG_FIELD = {
  waist_cm: 'waistCm', hips_cm: 'hipsCm', chest_cm: 'chestCm', arm_cm: 'armCm', thigh_cm: 'thighCm',
} as const

interface FormProps {
  /** Newest first. */
  logs: BodyLog[]
  today: string
  saving: boolean
  onSave: (date: string, values: LogValues) => Promise<void>
}

function MeasurementsForm({ logs, today, saving, onSave }: FormProps) {
  const [tape, setTape] = useState<Tape>(EMPTY_TAPE)
  const [date, setDate] = useState(today)
  const [focused, setFocused] = useState<TapeKey | null>(null)
  const [error, setError] = useState<string | null>(null)

  const { lengthMin: min, lengthMax: max } = PROGRESS_LIMITS

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const values: LogValues = {}
    for (const { key, label } of TAPE) {
      if (tape[key].trim() === '') continue
      const n = toNumber(tape[key])
      if (!(n >= min && n <= max)) {
        setError(`${label}: enter a value from ${min} to ${max} cm.`)
        return
      }
      values[key] = n
    }
    if (Object.keys(values).length === 0) {
      setError('Enter at least one measurement.')
      return
    }
    setError(null)
    try {
      await onSave(date || today, values)
    } catch (err) {
      setError(errText(err, 'Could not save. Try again.'))
    }
  }

  return (
    <form onSubmit={submit} className="pt-2" noValidate>
      <div className="grid grid-cols-2 gap-x-3 gap-y-3.5">
        {TAPE.map(({ key, label }) => {
          const last = logs.find((l) => l[LOG_FIELD[key]] != null)?.[LOG_FIELD[key]]
          return (
            <label key={key} className="block min-w-0">
              <span className="mb-1.5 block text-[15px] font-semibold leading-5 text-slate-900">{label}</span>
              <span className="relative block">
                <input
                  type="text" inputMode="decimal" autoComplete="off" aria-describedby="tape-hint"
                  placeholder={last != null ? fmtNum(last) : undefined}
                  value={tape[key]}
                  onChange={(e) => { setTape((t) => ({ ...t, [key]: e.target.value })); setError(null) }}
                  onFocus={() => setFocused(key)}
                  className="pill-field pr-11 text-xl"
                />
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[15px] text-slate-500">cm</span>
              </span>
            </label>
          )
        })}
      </div>
      <p id="tape-hint" className="mt-3 min-h-[38px] text-sm leading-[19px] text-slate-500">
        {TAPE.find((t) => t.key === focused)?.help ?? 'Same time of day, same way each time.'}
      </p>

      <div className="mt-2">
        <DateRow date={date} today={today} onChange={setDate} />
      </div>
      {error && <p role="alert" className="animate-soft-fade mt-3 text-[15px] font-semibold text-red-600">{error}</p>}
      <button type="submit" disabled={saving} className="pill-btn mt-5">{saving ? 'Saving…' : 'Save'}</button>
    </form>
  )
}

/** `formKey` changes on every opening, so the fields start empty. */
export function MeasurementsSheet({ open, onOpenChange, formKey, ...form }: FormProps & {
  open: boolean; onOpenChange: (open: boolean) => void; formKey: number
}) {
  return (
    <Sheet
      open={open} onOpenChange={onOpenChange} title="Add measurements"
      description="Fill in only what you measured. Grey is last time."
    >
      <MeasurementsForm key={formKey} {...form} />
    </Sheet>
  )
}
