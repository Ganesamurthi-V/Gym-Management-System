'use client'

import { useEffect } from 'react'
import posthog from 'posthog-js'

/**
 * PostHog product analytics + session replay for the owner console and member app.
 * The project token is write-only and public by design (it ships in every page's JS).
 *
 * Production only, and only when NEXT_PUBLIC_POSTHOG_KEY was set at build time, so local and
 * dev sessions never reach the project. Initialised in an effect so it stays off the server
 * and out of first render.
 *
 * Every screen here shows member names, phone numbers and payments, so nothing readable is
 * collected: autocapture drops element text, replays mask all text and inputs, and people are
 * identified by their opaque auth user id only (never email or phone).
 *
 * `capture_pageview: 'history_change'` records App Router client navigations, which a plain
 * first-load pageview would miss.
 */
export function PostHogProvider({ app, userId }: { app: 'owner' | 'member'; userId?: string }) {
  useEffect(() => {
    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY
    if (process.env.NODE_ENV !== 'production' || !key) return

    if (!posthog.__loaded) {
      posthog.init(key, {
        api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
        capture_pageview: 'history_change',
        person_profiles: 'identified_only',
        mask_all_text: true,
        session_recording: { maskAllInputs: true, maskTextSelector: '*' },
      })
    }

    posthog.register({ app })
    if (userId && posthog.get_distinct_id() !== userId) posthog.identify(userId, { app })
  }, [app, userId])

  return null
}
