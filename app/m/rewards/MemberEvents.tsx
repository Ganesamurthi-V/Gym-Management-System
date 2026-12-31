'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, Gift } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'
import { Stagger, StaggerItem } from '@/components/ui/motion'
import { barFill } from '@/lib/motion'
import { api } from '@/lib/api/client'
import type { MemberEvent } from '@/lib/gamification/events'
import { daysLeftText, goalSentence, rewardSentence } from '@/lib/gamification/eventCopy'
import { istToday } from '@/lib/gamification/periods'
import { cn } from '@/lib/utils'

/**
 * Challenges set by the gym owner, with the member's own progress.
 *
 * Fetched on the client from the member-events route rather than added to the
 * page's server fetch: the Rewards page already waits on four queries plus an
 * RPC, and a failure here must never blank the achievements below it, so this
 * block simply renders nothing on error or when there are no events.
 * Refetched when the tab regains focus so a check-in made at the desk shows up.
 */
export default function MemberEvents() {
  const [events, setEvents] = useState<MemberEvent[] | null>(null)
  const [today, setToday] = useState<string | null>(null)
  const reduce = useReducedMotion()

  useEffect(() => {
    let alive = true
    setToday(istToday())
    const load = async () => {
      try {
        const res = await api.get<{ data: { events: MemberEvent[] } }>('/api/gamification/member-events')
        if (alive) setEvents(res.data.events)
      } catch {
        /* keep whatever is shown; the block is optional */
      }
    }
    void load()
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setToday(istToday())
        void load()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  if (!events || events.length === 0 || !today) return null

  // The RPC sorts by end date and keeps recently ended challenges, so the tint goes to the first one still to finish.
  const soonest = events.find(ev => ev.endDate >= today && !ev.completed) ?? events.find(ev => ev.endDate >= today) ?? events[0]

  return (
    <section aria-labelledby="events-heading">
      <h2 id="events-heading" className="sr-only">
        Challenges
      </h2>
      <Stagger className="flex flex-col divide-y divide-surface-border">
        {[soonest, ...events.filter(ev => ev !== soonest)].map(ev => {
          const tinted = ev === soonest
          const upcoming = today < ev.startDate
          const ended = ev.endDate < today
          const pct = ev.goalTarget > 0 ? Math.min(1, ev.progress / ev.goalTarget) : 0
          const done = Math.min(ev.progress, ev.goalTarget)
          const toGo = ev.goalTarget - done
          const unit = ev.goalTarget === 1 ? 'day' : 'days'
          const reward = rewardSentence(ev)
          return (
            <StaggerItem key={ev.id} className={tinted ? 'tint' : 'py-4 last:pb-0'}>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="min-w-0 break-words text-[19px] font-bold leading-[26px] tracking-[-0.01em] text-slate-900">{ev.title}</h3>
                <span className={cn('shrink-0 text-[15px] font-bold tabular-nums', ev.completed || ended ? 'text-slate-500' : 'text-amber-700')}>
                  {daysLeftText(ev, today)}
                </span>
              </div>
              <p className="text-base leading-[22px] text-slate-500">{goalSentence(ev)}</p>
              {ev.description && <p className="mt-0.5 break-words text-sm text-slate-500">{ev.description}</p>}

              {!upcoming && (
                <>
                  <div
                    role="progressbar"
                    aria-label={`${ev.title} progress`}
                    aria-valuemin={0}
                    aria-valuemax={ev.goalTarget}
                    aria-valuenow={done}
                    className={cn('mb-1.5 mt-2.5 h-2.5 overflow-hidden rounded-full', tinted ? 'bg-surface-card' : 'bg-slate-100')}
                  >
                    <motion.div
                      className={`h-full origin-left rounded-full ${ev.completed ? 'bg-emerald-500' : 'bg-emphasis'}`}
                      initial={{ scaleX: reduce ? pct : 0 }}
                      whileInView={{ scaleX: pct }}
                      viewport={{ once: true }}
                      transition={reduce ? { duration: 0 } : barFill}
                    />
                  </div>
                  <p className="text-base font-bold leading-[22px] tabular-nums text-slate-900">
                    {done} of {ev.goalTarget} {unit}
                    {!ev.completed && !ended && toGo > 0 && `, ${toGo} to go`}
                  </p>
                </>
              )}

              {ev.completed ? (
                <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-emerald-700">
                  <p className="flex items-center gap-1.5 text-[15px] font-bold">
                    <CheckCircle2 aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
                    {ev.rewardXp > 0 ? `Completed, ${ev.rewardXp.toLocaleString('en-IN')} XP added` : 'Completed'}
                  </p>
                  {ev.rewardText && (
                    <p className="mt-1 break-words text-sm font-medium">
                      {ev.rewardGiven ? `Collected: ${ev.rewardText}` : `Collect your ${ev.rewardText} at the desk`}
                    </p>
                  )}
                </div>
              ) : (
                reward && (
                  <p
                    className={cn(
                      'mt-2.5 flex items-center gap-2.5 border-t pt-[11px] text-base font-semibold text-slate-900',
                      // The usual line colour vanishes on the grey block in dark mode.
                      tinted ? 'border-slate-200' : 'border-surface-border',
                    )}
                  >
                    <Gift aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-600" />
                    <span className="min-w-0 break-words">Reward: {reward}</span>
                  </p>
                )
              )}
            </StaggerItem>
          )
        })}
      </Stagger>
    </section>
  )
}
