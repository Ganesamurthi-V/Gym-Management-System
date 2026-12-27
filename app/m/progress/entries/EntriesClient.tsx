'use client'

import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { api } from '@/lib/api/client'
import { useRefresh } from '@/lib/hooks/useRefresh'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { fmtNum, longDate, shortDate } from '@/lib/progress/chart'
import { fmtChange } from '@/lib/progress/overview'
import { buildReport } from '@/lib/progress/report'
import { cn } from '@/lib/utils'
import type { BodyLog, BodyProfile } from '@/types/progress'
import { TONE_CLASS, errText } from '../fields'

function measurementText(l: BodyLog): string {
  const parts: string[] = []
  if (l.waistCm != null) parts.push(`waist ${fmtNum(l.waistCm)}`)
  if (l.hipsCm != null) parts.push(`hips ${fmtNum(l.hipsCm)}`)
  if (l.chestCm != null) parts.push(`chest ${fmtNum(l.chestCm)}`)
  if (l.armCm != null) parts.push(`arm ${fmtNum(l.armCm)}`)
  if (l.thighCm != null) parts.push(`thigh ${fmtNum(l.thighCm)}`)
  const text = parts.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function EntriesClient({ logs, profile }: { logs: BodyLog[]; profile: BodyProfile | null }) {
  const [, refresh] = useRefresh()
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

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
    <>
      <MemberTopBar variant="sub" title="Entries" backHref="/m/progress?tab=body" backLabel="Back to Body" />
      <MemberHero overlap>
        <HeroTitle className="mt-0.5 text-[30px] leading-9">{logs.length} {logs.length === 1 ? 'entry' : 'entries'}</HeroTitle>
        <HeroText className="mt-0.5">Your first was on {shortDate(logs[logs.length - 1].loggedOn)}</HeroText>
      </MemberHero>
      <MemberBody overlap>
        <div className="tile-float px-[18px] py-1">
          {error && <p role="alert" className="animate-soft-fade pt-3 text-[15px] font-semibold text-red-600">{error}</p>}
          <ul className="divide-y divide-surface-border">
            {logs.map((l, i) => {
              const extra = measurementText(l)
              // `logs` is newest first, so the weighed entry before this one comes later in the list.
              const previous = logs.slice(i + 1).find((p) => p.weightKg != null)
              const row = l.weightKg != null && previous
                ? buildReport([previous, l], profile).rows.find((r) => r.key === 'weight')
                : undefined
              return (
                <li key={l.id} className="flex min-h-[72px] items-center gap-2.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-semibold leading-6 text-slate-900">
                      {l.weightKg != null ? `${fmtNum(l.weightKg)} kg` : 'Measurements'}
                      <span className="ml-3 inline-block text-[15px] font-normal text-slate-500">{shortDate(l.loggedOn)}</span>
                    </p>
                    {extra && <p className="mt-px text-sm leading-[19px] text-slate-500">{extra}</p>}
                  </div>
                  {row?.change != null && (
                    <span className={cn('shrink-0 text-[15px] font-bold', TONE_CLASS[row.tone])}>{fmtChange('weight', row.change)}</span>
                  )}
                  {l.weightKg != null && !previous && <span className="shrink-0 text-[15px] font-bold text-slate-500">Start</span>}
                  <button
                    type="button" onClick={() => remove(l)} disabled={deletingId === l.id}
                    aria-label={`Delete entry for ${longDate(l.loggedOn)}`}
                    className="-mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:text-red-600 disabled:opacity-60"
                  >
                    <Trash2 className="h-5 w-5" aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </MemberBody>
    </>
  )
}
