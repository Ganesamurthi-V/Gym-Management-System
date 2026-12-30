'use client'

import { useEffect } from 'react'
import posthog from 'posthog-js'
import { NO_RECORDING_KEY, isRecordingHost } from '@/lib/local-host'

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
 *
 * `testAccount` stops the recording for our own test gyms and remembers it in this browser, so the
 * next page load never starts one. Undefined means "not known": leave the recorder as it is.
 */
export function PostHogProvider({ app, userId, gymName, label, testAccount }: {
  app: 'owner' | 'member'
  userId?: string
  gymName?: string
  label?: string
  testAccount?: boolean
}) {
  useEffect(() => {
    if (!posthog.__loaded) return
    if (testAccount !== undefined) {
      try {
        if (testAccount) window.localStorage.setItem(NO_RECORDING_KEY, '1')
        else window.localStorage.removeItem(NO_RECORDING_KEY)
      } catch {
        // Storage blocked: recording is still stopped below, just not remembered.
      }
      if (testAccount) posthog.stopSessionRecording()
      // A real account signing in on a browser a test account used before.
      else if (posthog.config.disable_session_recording && isRecordingHost(window.location.hostname)) {
        posthog.startSessionRecording()
      }
    }
    posthog.register({ app })
    // Also called for an already identified user, so existing profiles pick up the name. posthog-js
    // skips the event when the same properties were already sent on this page load.
    if (userId) posthog.identify(userId, { app, ...(gymName && label ? { name: label, gym_name: gymName } : {}) })
  }, [app, userId, gymName, label, testAccount])

  return null
}
