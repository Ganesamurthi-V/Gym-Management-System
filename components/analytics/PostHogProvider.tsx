'use client'

import { useEffect } from 'react'
import posthog from 'posthog-js'

/**
 * Attributes PostHog events to the signed-in user and tags them with the app.
 *
 * PostHog itself is initialised once in `instrumentation-client.ts` (that is also where the
 * privacy settings live: text masking, masked replays, identified-only profiles). This only
 * identifies, using the opaque auth user id the server layout already verified: no email, no
 * name, no extra network call. A no-op when PostHog is not configured.
 */
export function PostHogProvider({ app, userId }: { app: 'owner' | 'member'; userId?: string }) {
  useEffect(() => {
    if (!posthog.__loaded) return
    posthog.register({ app })
    if (userId && posthog.get_distinct_id() !== userId) posthog.identify(userId, { app })
  }, [app, userId])

  return null
}
