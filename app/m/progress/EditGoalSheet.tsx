'use client'

import { useState } from 'react'
import { api } from '@/lib/api/client'
import { dayNumber } from '@/lib/progress/chart'
import { Sheet } from '@/components/ui/motion'
import type { BodyGoal, BodyProfile } from '@/types/progress'
import { Field, GoalPicker, TargetFields, Unit, errText, numberInput, targetBody, type PlanBasis } from './fields'

export function EditGoalSheet({ profile, basis, today, open, setOpen, onDone }: {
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
    <Sheet open={open} onOpenChange={setOpen} title="Edit goal" description="Height, goal and target weight">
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
        {error && <p role="alert" className="animate-soft-fade text-[15px] font-semibold text-red-600">{error}</p>}
        <div className="flex gap-2.5">
          <button type="button" onClick={() => setOpen(false)} className="pill-btn-outline">Cancel</button>
          <button type="submit" disabled={saving} className="pill-btn min-h-[52px]">{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Sheet>
  )
}

