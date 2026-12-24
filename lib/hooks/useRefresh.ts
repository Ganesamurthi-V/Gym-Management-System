'use client'

import { useCallback, useEffect, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { refreshRunning } from '@/lib/net/resilientRefresh'

const RETRY_MS = 10_000

/**
 * `router.refresh()` that reports when the fresh data has landed, and always gets there.
 *
 * Next.js can lose a refresh when navigations interrupt it: about 1 in 10 under a stress test of random
 * refreshes, taps and Back on a slow network. From its source, a navigation takes the running entry off
 * the router queue but leaves `queue.last` pointing at it, so what is queued next can hang off a dead
 * entry (dispatchAction in next/dist/client/components/app-router-instance.js). The transition would
 * then stay pending until something else refreshes; asking again starts a new one, which finishes both.
 * Never while one is still on its way: React waits for the newest, so on a link where a refresh takes longer
 * than this interval the fresh data would never be shown.
 */
export function useRefresh(): [refreshing: boolean, refresh: () => void] {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const refresh = useCallback(() => startRefresh(() => router.refresh()), [router])

  useEffect(() => {
    if (!refreshing) return
    const timer = setInterval(() => {
      if (navigator.onLine !== false && !refreshRunning()) router.refresh()
    }, RETRY_MS)
    return () => clearInterval(timer)
  }, [refreshing, router])

  return [refreshing, refresh]
}
