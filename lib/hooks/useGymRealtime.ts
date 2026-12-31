'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useRealtimeChannel, type ChannelSubscription } from './useRealtimeChannel'

/**
 * Polls for gym-scoped data changes and triggers a Server Component refresh.
 *
 * ─── WHAT CHANGED (Phase 4) ─────────────────────────────────────────────────
 * Previously subscribed to Supabase Realtime `postgres_changes` and called
 * `router.refresh()` on every row event. Now it polls via `useRealtimeChannel`,
 * which calls `onResync` (= `router.refresh()`) on an interval while the tab is
 * visible, and on return to it.
 *
 * The `tables` and `gymId` args are kept for call-site compatibility; they are
 * semantically inert because the refresh loads whatever the Server Component
 * fetches, which is already scoped to the user's gym by RLS + withAuth.
 *
 * Usage (unchanged at call sites):
 *   useGymRealtime(gymId, ['members', 'memberships', 'attendance'])
 */
export function useGymRealtime(
  gymId: string | null | undefined,
  tables: string[],
  options?: { enabled?: boolean; debounceMs?: number; pollIntervalMs?: number },
) {
  const router = useRouter()
  const enabled = (options?.enabled ?? true) && Boolean(gymId) && tables.length > 0

  const handleChange = useCallback(() => {
    router.refresh()
  }, [router])

  // Subscriptions kept for interface compatibility; useRealtimeChannel only
  // calls onResync now.
  const subscriptions: ChannelSubscription[] = tables.flatMap((table) => [
    {
      type: 'postgres_changes' as const,
      filter: { event: '*' as const, schema: 'public', table, filter: `gym_id=eq.${gymId}` },
      callback: handleChange,
    },
  ])

  return useRealtimeChannel({
    channelName: `gym-${gymId}-${tables.sort().join('-')}`,
    subscriptions,
    enabled,
    pollIntervalMs: options?.pollIntervalMs,
    onResync: handleChange,
    // `handleChange` is `router.refresh()`, which re-runs the whole server tree.
    // On a fresh document load the server rendered that tree microseconds ago, so
    // refreshing immediately doubled every page load's database work for no new
    // data. In-app navigations still resync, because the Router Cache can serve a
    // payload up to 180s old there.
    skipInitialResyncOnFreshLoad: true,
  })
}
