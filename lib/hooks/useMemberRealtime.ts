'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'

/**
 * Polls for member-scoped data changes with a Server Component refresh.
 *
 * ─── WHAT CHANGED (Phase 4) ─────────────────────────────────────────────────
 * Previously subscribed to Supabase Realtime `postgres_changes` on 5 tables.
 * Now it polls on an interval + foreground, without opening a WebSocket to
 * `wss://*.supabase.co`.
 *
 * The debounce is kept: if multiple triggers queue up within 1.5 s (e.g.
 * batch attendance marks), only one refresh fires.
 *
 * Security: data access is still gated by RLS through the server components
 * that the refresh hits. No per-table subscription filtering needed.
 *
 * Usage (unchanged): mount once in the member shell (MemberDataWarmer).
 */
export function useMemberRealtime() {
  const router = useRouter()
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let cancelled = false

    const refresh = () => {
      if (cancelled) return
      // Debounce: rapid successive triggers produce a single refresh.
      if (debounceRef.current) clearTimeout(debounceRef.current)
      debounceRef.current = setTimeout(() => {
        if (cancelled) return
        router.refresh()
      }, 1_500)
    }

    // Initial sync on mount.
    refresh()

    // Polling interval (30 s) replaces the Realtime WebSocket nudge.
    const interval = setInterval(refresh, 30_000)

    // Foreground resync — same as before.
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      cancelled = true
      clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibility)
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [router])
}
