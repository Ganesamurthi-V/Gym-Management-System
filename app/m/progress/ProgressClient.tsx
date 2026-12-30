'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { motion } from 'framer-motion'
import { api } from '@/lib/api/client'
import { useRefresh } from '@/lib/hooks/useRefresh'
import { logBody, weightSeries, type LogValues } from '@/lib/progress/overview'
import { measurementsDue, type MetricKey } from '@/lib/progress/report'
import { rememberView } from '@/lib/member/backTrail'
import { spring } from '@/lib/motion'
import type { VisitSummary } from '@/lib/progress/visits'
import { cn } from '@/lib/utils'
import { NotificationBell } from '@/components/member/NotificationBell'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { heroTab, heroTabs } from '@/components/member/MemberHero'
import type { BodyLog, BodyProfile } from '@/types/progress'
import { Baseline } from './Baseline'
import { BodyTab } from './BodyTab'
import { EditGoalSheet } from './EditGoalSheet'
import { LogWeightSheet, type Loggable } from './LogWeightSheet'
import { MeasurementsSheet } from './MeasurementsSheet'
import { OverviewTab } from './OverviewTab'
import { PlanTab } from './PlanTab'

const TABS = [['overview', 'Overview'], ['body', 'Body'], ['plan', 'Plan']] as const
type TabKey = (typeof TABS)[number][0]

type SavedBody = ReturnType<typeof logBody>

/** The loaded entries with the ones saved on this screen laid over them, newest first. */
function withSaved(logs: BodyLog[], saved: Record<string, SavedBody>): BodyLog[] {
  const fresh = Object.values(saved).map((b): BodyLog => ({
    id: b.logged_on, loggedOn: b.logged_on,
    weightKg: b.weight_kg ?? null, waistCm: b.waist_cm ?? null, hipsCm: b.hips_cm ?? null,
    chestCm: b.chest_cm ?? null, armCm: b.arm_cm ?? null, thighCm: b.thigh_cm ?? null,
  }))
  return [...fresh, ...logs.filter((l) => !saved[l.loggedOn])].sort((a, b) => b.loggedOn.localeCompare(a.loggedOn))
}

export function ProgressClient({ logs, profile, today, visits, latestNoticeAt }: {
  logs: BodyLog[]; profile: BodyProfile | null; today: string; visits: VisitSummary; latestNoticeAt: string | null
}) {
  // In the URL, so the phone's Back button from Entries returns to the tab it came from.
  const param = useSearchParams().get('tab')
  const tab: TabKey = param === 'body' || param === 'plan' ? param : 'overview'
  const url = tab === 'overview' ? '/m/progress' : `/m/progress?tab=${tab}`
  useEffect(() => rememberView('/m/progress', url), [url])
  const [metric, setMetric] = useState<MetricKey | null>(null)
  const [sheet, setSheet] = useState<'weight' | 'tape' | 'goal' | null>(null)
  const [measure, setMeasure] = useState<Loggable>('weight')
  const [opened, setOpened] = useState(0)
  const [saving, setSaving] = useState(false)
  // router.refresh() takes a moment, and a second save on a day replaces the whole entry:
  // without this the next save would be built from stale `logs` and drop what was just saved.
  const [saved, setSaved] = useState<Record<string, SavedBody>>({})

  const [, refresh] = useRefresh()

  if (!profile || logs.length === 0) {
    return <Baseline profile={profile} today={today} latestNoticeAt={latestNoticeAt} onSaved={refresh} />
  }

  const knownLogs = withSaved(logs, saved)
  const monthlyDue = measurementsDue(logs, today)
  const weighed = weightSeries(logs)
  const firstWeighed = weighed[0]

  // History API rather than the router: switching is instant, with no server trip.
  function goTab(next: TabKey) {
    window.history.replaceState(null, '', next === 'overview' ? '/m/progress' : `/m/progress?tab=${next}`)
    window.scrollTo(0, 0)
  }

  function onTabKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const at = TABS.findIndex(([key]) => key === tab)
    const to =
      e.key === 'ArrowRight' ? (at + 1) % TABS.length
        : e.key === 'ArrowLeft' ? (at + TABS.length - 1) % TABS.length
          : e.key === 'Home' ? 0
            : e.key === 'End' ? TABS.length - 1
              : null
    if (to == null) return
    e.preventDefault()
    goTab(TABS[to][0])
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[to].focus()
  }

  function open(next: 'weight' | 'tape') {
    setOpened((n) => n + 1)
    setSheet(next)
  }

  function openLog(next: Loggable) {
    setMeasure(next)
    open('weight')
  }

  const closeSheet = (isOpen: boolean) => {
    if (!isOpen) setSheet(null)
  }

  /** Throws on failure, so the sheet can show the error and keep what was typed. */
  async function saveEntry(date: string, values: LogValues) {
    const body = logBody(knownLogs, date, values)
    setSaving(true)
    try {
      await api.post('/api/member/body-logs', body)
      setSaved((s) => ({ ...s, [date]: body }))
      setSheet(null)
      refresh()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page-wide">
      <MemberTopBar variant="root" title="Progress" actions={<NotificationBell latestAt={latestNoticeAt} />} />

      {/* A phone held sideways: the tabs move up into the top bar's row, which saves their height. */}
      <div className="bg-hero [@media(min-width:768px)_and_(max-height:500px)]:pointer-events-none [@media(min-width:768px)_and_(max-height:500px)]:relative [@media(min-width:768px)_and_(max-height:500px)]:z-[calc(var(--z-sticky)+1)] [@media(min-width:768px)_and_(max-height:500px)]:-mt-[68px] [@media(min-width:768px)_and_(max-height:500px)]:bg-transparent [@media(min-width:768px)_and_(max-height:500px)]:py-2">
        <div className="page-container">
          <div
            role="tablist" aria-label="Progress sections" onKeyDown={onTabKey}
            className={cn(heroTabs, '[@media(min-width:768px)_and_(max-height:500px)]:pointer-events-auto [@media(min-width:768px)_and_(max-height:500px)]:mx-auto [@media(min-width:768px)_and_(max-height:500px)]:w-[372px]')}
          >
            {TABS.map(([key, label]) => (
              <button
                key={key} type="button" role="tab" id={`progress-tab-${key}`} aria-controls="progress-panel"
                aria-selected={tab === key} tabIndex={tab === key ? 0 : -1} onClick={() => goTab(key)}
                // The sliding line below replaces the still one.
                className={cn('relative', heroTab(tab === key), 'after:hidden')}
              >
                {tab === key && <motion.span layoutId="progress-tab" transition={spring} className="absolute inset-x-0 -bottom-px h-[3px] bg-white" />}
                <span className="relative flex items-center gap-1.5">
                  {label}
                  {key === 'body' && monthlyDue && (
                    <>
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                      <span className="sr-only">, Monthly check-in is due</span>
                    </>
                  )}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div role="tabpanel" id="progress-panel" aria-labelledby={`progress-tab-${tab}`}>
        {tab === 'overview' && (
          <OverviewTab
            logs={logs} profile={profile} today={today} visits={visits}
            onLog={() => openLog('weight')} onSetTarget={() => setSheet('goal')} onMeasure={() => open('tape')}
            onOpenBody={(key) => { setMetric(key); goTab('body') }}
          />
        )}
        {tab === 'body' && (
          <BodyTab logs={logs} profile={profile} today={today} metric={metric} onMetric={setMetric} onMeasure={() => open('tape')} onLog={openLog} />
        )}
        {tab === 'plan' && (
          <PlanTab logs={logs} profile={profile} today={today} onEdit={() => setSheet('goal')} onLog={() => openLog('weight')} />
        )}
      </div>

      <LogWeightSheet
        open={sheet === 'weight'} onOpenChange={closeSheet} formKey={opened} measure={measure}
        logs={knownLogs} profile={profile} today={today} saving={saving} onSave={saveEntry}
      />
      <MeasurementsSheet
        open={sheet === 'tape'} onOpenChange={closeSheet} formKey={opened}
        logs={knownLogs} today={today} saving={saving} onSave={saveEntry}
      />
      <EditGoalSheet
        key={`${profile.heightCm}-${profile.goal}-${profile.targetWeightKg}-${profile.targetDate}`}
        profile={profile} today={today} open={sheet === 'goal'} setOpen={(v) => setSheet(v ? 'goal' : null)} onDone={refresh}
        basis={{
          startWeightKg: firstWeighed?.value ?? 0, startDate: firstWeighed?.date ?? today,
          currentWeightKg: weighed[weighed.length - 1]?.value ?? 0,
        }}
      />
    </div>
  )
}
