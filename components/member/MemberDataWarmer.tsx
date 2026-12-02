'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useMemberRealtime } from '@/lib/hooks/useMemberRealtime'

/** Routes reachable from the bottom nav and the home quick-actions. */
const WARM_ROUTES = [
  '/m/home',
  '/m/workout',
  '/m/progress',
  '/m/rewards',
  '/m/leaderboard',
  '/m/profile',
  '/m/membership',
  '/m/attendance',
] as const

/**
 * Warms the Next.js Router Cache once the current page has painted:
 * `router.prefetch()` pulls each tab's RSC payload into memory so a tap renders
 * instantly with no server round trip.
 *
 * Runs after a short idle delay so it never competes with the render of the
 * page the user is actually looking at. Renders nothing.
 */
export function MemberDataWarmer() {
  const router = useRouter()

  // Polls so changes to memberships, attendance, programs or the profile show up.
  useMemberRealtime()

  useEffect(() => {
    let cancelled = false

    const warm = () => {
      if (cancelled) return
      for (const route of WARM_ROUTES) router.prefetch(route)
    }

    // Prefer real idle time; fall back to a timeout on Safari/older browsers.
    const supportsIdle = 'requestIdleCallback' in window
    const handle = supportsIdle
      ? window.requestIdleCallback(warm, { timeout: 2000 })
      : window.setTimeout(warm, 600)

    return () => {
      cancelled = true
      if (supportsIdle) window.cancelIdleCallback(handle)
      else window.clearTimeout(handle)
    }
  }, [router])

  return null
}
