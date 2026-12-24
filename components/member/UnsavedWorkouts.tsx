'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle } from 'lucide-react'
import { discardWorkout, isOutboxOf, onWorkoutSaved, openOutbox, saveWorkout, useUnsentWorkouts } from '@/app/m/workout/outbox'
import { longDate, istDateOf } from '@/lib/progress/chart'

/**
 * Shown on every member page while a finished workout is still not on the server, so it can never be
 * lost silently: the member may have left the workout screen, or closed the app, before the save failed.
 */
export function UnsavedWorkouts({ memberId }: { memberId: string }) {
  const router = useRouter()
  const failed = useUnsentWorkouts().filter((e) => e.error)

  useEffect(() => { openOutbox(memberId) }, [memberId])
  // History, streak and "done today" come from the server: fetch them again once it has the workout.
  useEffect(() => onWorkoutSaved(() => router.refresh()), [router])

  // Until the effect above has run these belong to whoever was signed in before.
  if (failed.length === 0 || !isOutboxOf(memberId)) return null
  return (
    <div className="space-y-2 px-4 pt-3">
      {failed.map(({ payload, sending, error }) => (
        <div key={payload.client_id} role="alert" className="rounded-3xl border border-amber-200 bg-amber-50 p-4">
          <p className="flex items-center gap-2 text-sm font-bold text-amber-700">
            <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
            Workout not saved yet
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {[payload.program_name, payload.day_label, longDate(istDateOf(payload.started_at))].filter(Boolean).join(' · ')}. {error}
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={sending}
              aria-busy={sending}
              onClick={() => void saveWorkout(payload)}
              className="min-h-[44px] rounded-full bg-brand-500 px-5 text-sm font-bold text-white disabled:opacity-60"
            >
              {sending ? 'Saving…' : 'Retry'}
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() => { if (window.confirm('Delete this unsaved workout from your phone?')) discardWorkout(payload.client_id) }}
              className="min-h-[44px] rounded-full px-4 text-sm font-semibold text-slate-600 disabled:opacity-60"
            >
              Discard
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
