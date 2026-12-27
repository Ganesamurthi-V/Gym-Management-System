'use client'

import { useEffect } from 'react'
import posthog from 'posthog-js'

/**
 * Attributes PostHog events to the signed-in user and tags them with the app.
 *
 * PostHog itself is initialised once in `instrumentation-client.ts` (that is also where the
 * privacy settings live: text masking, masked replays, identified-only profiles). This only
 * identifies, using the opaque auth user id the server layout already verified. A no-op when
 * PostHog is not configured.
 *
 * `label` becomes the person's `name`, which PostHog shows as the recording title instead of the
 * raw id. It carries the gym name and, for members, their GF number: never a member's own name,
 * phone or email.
 */
export function PostHogProvider({ app, userId, gymName, label }: {
  app: 'owner' | 'member'
  userId?: string
  gymName?: string
  label?: string
}) {
  useEffect(() => {
    if (!posthog.__loaded) return
    posthog.register({ app })
    // Also called for an already identified user, so existing profiles pick up the name. posthog-js
    // skips the event when the same properties were already sent on this page load.
    if (userId) posthog.identify(userId, { app, ...(gymName && label ? { name: label, gym_name: gymName } : {}) })
  }, [app, userId, gymName, label])

  return null
}
