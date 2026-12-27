'use client'

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Users, Trophy } from 'lucide-react'
import type { MemberAppData } from '@/types/member-app'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import type { PortalRow } from '@/features/member-app/utils/optimistic'
import { useRealtimeChannel } from '@/lib/hooks/useRealtimeChannel'
import AppSummary from '@/features/member-app/components/AppSummary'
import MemberPortalTable from '@/features/member-app/components/MemberPortalTable'
import GamificationPanel from '@/features/member-app/components/GamificationPanel'
import { tourAttr } from '@/lib/tours/anchors'

type TabId = 'portal' | 'gamification'

const TABS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'portal',       label: 'Members', icon: Users },
  { id: 'gamification', label: 'Rewards', icon: Trophy },
]

export default function MemberAppClient({
  gymId,
  initialData,
}: {
  gymId: string
  gymName: string
  initialData: MemberAppData
}) {
  const router = useRouter()
  const [tab, setTab] = useState<TabId>('portal')
  const { value: portalRows, mutate, isPending } =
    useOptimistic<PortalRow[]>(initialData.portalRows, 'member-portal')

  // Realtime: subscribe to member table changes for this gym
  const handleRealtimeChange = useCallback(() => {
    // Server re-fetch to get fresh data (busts the 60s cache via revalidate)
    router.refresh()
  }, [router])

  useRealtimeChannel({
    channelName: `owner_member_app_${gymId}`,
    subscriptions: [
      {
        type: 'postgres_changes',
        filter: {
          event: 'UPDATE',
          schema: 'public',
          table: 'members',
          filter: `gym_id=eq.${gymId}`,
        },
        callback: handleRealtimeChange,
      },
      {
        type: 'postgres_changes',
        filter: {
          event: 'INSERT',
          schema: 'public',
          table: 'members',
          filter: `gym_id=eq.${gymId}`,
        },
        callback: handleRealtimeChange,
      },
    ],
    onResync: handleRealtimeChange,
  })

  return (
    <div className="max-w-8xl mx-auto space-y-5 sm:space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-lg sm:text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
          Member App
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          See who uses the member app and invite the rest.
        </p>
      </div>

      {/* Summary: derived from current rows so it updates right after a mutation */}
      <div {...tourAttr('memberAppOverview')}>
        <AppSummary rows={portalRows} onMutationComplete={handleRealtimeChange} />
      </div>

      {/* Tabs */}
      <div {...tourAttr('memberAppTabs')} className="border-b border-surface-border overflow-x-auto">
        <div role="tablist" aria-label="Member app sections" className="flex gap-1 min-w-max">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`tab-${id}`}
                aria-selected={active}
                aria-controls={`panel-${id}`}
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold border-b-2 -mb-px whitespace-nowrap transition-colors ${
                  active
                    ? 'border-brand-500 text-brand-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Panel */}
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'portal' && <MemberPortalTable rows={portalRows} mutate={mutate} isPending={isPending} />}
        {tab === 'gamification' && (
          <GamificationPanel summary={initialData.gamification} leaderboard={initialData.leaderboard} />
        )}
      </div>
    </div>
  )
}
