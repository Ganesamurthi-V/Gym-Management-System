'use client'

import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { HeroText, HeroTitle, MemberBody } from '@/components/member/MemberHero'
import { fmtNum, shortDate } from '@/lib/progress/chart'
import { currentPlan, currentStructuredPlan, planHero, progressState, weightSeries } from '@/lib/progress/overview'
import { BMI_WARNING_TEXT, foodList, planMessage, weekList } from '@/lib/progress/plan'
import { cn } from '@/lib/utils'
import type { BodyLog, BodyProfile } from '@/types/progress'
import { TabHero } from './HeroLine'

const LISTS = [['week', 'Every week'], ['food', 'Food and rest']] as const

// The path draws stop by stop: each half of the track takes half a step.
const STOP_MS = 180
const trackStyle = (halves: number) => ({ animationDuration: `${STOP_MS / 2}ms`, animationTimingFunction: 'linear', animationDelay: `${halves * (STOP_MS / 2)}ms` })

/** "Now" then every milestone on one line. More than five stops scroll sideways, with a part of the next showing. */
function MilestonePath({ stops }: { stops: { label: string; value: number }[] }) {
  const scrolls = stops.length > 5
  return (
    <div
      {...(scrolls && { tabIndex: 0, role: 'group', 'aria-label': 'Milestones, scroll sideways for more' })}
      className={cn(scrolls && 'no-scrollbar overflow-x-auto rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-white')}
    >
      <ol aria-label="Milestones" className="flex py-1.5">
        {stops.map((s, i) => (
          <li key={s.label} className={cn('relative flex min-w-0 flex-col items-center gap-[7px]', scrolls ? 'w-[22%] shrink-0' : 'flex-1')}>
            {/* The track, in two halves so it starts at the first dot and ends at the last. */}
            {i > 0 && <span aria-hidden="true" className="animate-draw-right absolute left-0 right-1/2 top-10 h-1 bg-hero-track" style={trackStyle(i * 2 - 1)} />}
            {i < stops.length - 1 && <span aria-hidden="true" className="animate-draw-right absolute left-1/2 right-0 top-10 h-1 bg-hero-track" style={trackStyle(i * 2)} />}
            <span className={cn('text-[17px] leading-[22px]', i === 1 ? 'font-bold' : 'font-semibold', i < 2 ? 'text-white' : 'text-hero-silver')}>
              {fmtNum(s.value)}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'animate-soft-fade relative h-6 w-6 rounded-full',
                i === 0 ? 'bg-white' : 'border-4 bg-hero',
                i === 1 && 'border-white',
                i > 1 && 'border-hero-line',
              )}
              style={{ animationDelay: `${i * STOP_MS}ms` }}
            />
            <span className={cn('whitespace-nowrap text-sm font-medium leading-[18px]', i === 1 ? 'text-white' : 'text-hero-muted')}>{s.label}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function PlanTab({ logs, profile, today, onEdit, onLog }: Readonly<{
  logs: BodyLog[]; profile: BodyProfile; today: string; onEdit: () => void; onLog: () => void
}>) {
  const [list, setList] = useState<(typeof LISTS)[number][0]>('week')
  const state = progressState(logs, profile, today)
  const hero = planHero(logs, profile, today)
  const plan = currentPlan(logs, profile, today)
  const structured = state === 'active' ? currentStructuredPlan(logs, profile, today) : null
  const series = weightSeries(logs)
  const weight = series.length ? series[series.length - 1].value : null
  const { rows, note } = list === 'week' ? weekList(profile.goal) : foodList(profile.goal, weight)
  const warnings = [
    ...(plan?.verdict === 'too_fast' ? [planMessage(plan, profile.goal)] : []),
    ...(plan?.bmiWarning ? [BMI_WARNING_TEXT] : []),
  ]

  return (
    <>
      <TabHero
        head={
          <>
            <HeroTitle className="break-words">{hero.title}</HeroTitle>
            <HeroText className="mt-0.5">{hero.text}</HeroText>
          </>
        }
      >
        {structured && weight != null && (
          <MilestonePath
            stops={[
              { label: 'Now', value: weight },
              ...structured.milestones.map((m) => ({ label: shortDate(m.date), value: m.expectedWeightKg })),
            ]}
          />
        )}
      </TabHero>
      <MemberBody>
        <section>
          {warnings.map((w) => (
            <p key={w} className="mb-3 flex gap-2.5 text-[15px] leading-[21px] text-amber-700">
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" />
              <span className="min-w-0">{w}</span>
            </p>
          ))}
          <div role="group" aria-label="Plan details" className="flex gap-1 rounded-[14px] bg-slate-100 p-1">
            {LISTS.map(([key, label]) => (
              <button
                key={key} type="button" aria-pressed={list === key} onClick={() => setList(key)}
                className={cn(
                  'min-h-[44px] min-w-0 flex-1 rounded-[10px] text-[15px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis',
                  list === key ? 'bg-surface-card font-bold text-slate-900' : 'font-semibold text-slate-500',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <dl className="mt-1.5 divide-y divide-surface-border border-b border-surface-border">
            {rows.map((r) => (
              <div key={r.label} className="flex min-h-[52px] items-center justify-between gap-3.5 py-1.5 text-base leading-[21px]">
                <dt className="text-slate-500">{r.label}</dt>
                <dd className="min-w-0 text-right font-bold text-slate-900">{r.value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-sm leading-[19px] text-slate-500">{note}</p>
        </section>
        {state === 'no_weight' ? (
          <button type="button" onClick={onLog} className="pill-btn">Log weight</button>
        ) : (
          <button type="button" onClick={onEdit} className="pill-btn-outline">{state === 'no_target' ? 'Set target' : 'Edit goal'}</button>
        )}
      </MemberBody>
    </>
  )
}
