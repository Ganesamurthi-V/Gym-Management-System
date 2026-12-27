import type { Metadata } from 'next'
import { Suspense } from 'react'
import { SmoothScrollProvider } from '@/components/providers/SmoothScrollProvider'
import AppShell from '@/components/layout/AppShell'
import { ClarityScript } from '@/components/analytics/ClarityScript'
import { PostHogProvider } from '@/components/analytics/PostHogProvider'
import { getAuthUser, getGymCore } from '@/lib/dal'
import { isRecordingExcludedGym } from '@/lib/analytics-exclusions'

/**
 * Owner console layout.
 *
 * Everything that used to live in the root layout (SmoothScrollProvider +
 * AppShell, which owns the sidebar, header, trial banner and the subscription
 * paywall) moved here during the unified-app migration. The root layout is now
 * shell-less so `/m/*`, `/auth/*` and `/activate/*` are not wrapped in owner
 * chrome.
 *
 * `manifest` is declared per-subtree so installing the PWA from an owner page
 * yields the owner app (start_url `/owner/dashboard`), while installing from a
 * member page yields the member app. Nested metadata overrides the root value.
 */
export const metadata: Metadata = {
  title: {
    default: 'gymflow — Gym Management',
    template: '%s — gymflow',
  },
  manifest: '/manifest-owner.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'gymflow',
  },
  // The owner console is private. `robots.ts` disallows /owner/, which stops
  // crawlers fetching it; this is the directive that actually keeps the URLs out
  // of the index if one is ever discovered through an external link.
  robots: {
    index: false,
    follow: false,
  },
}

/**
 * Separate from the layout so waiting for the gym row (~200ms) never holds back the shell. Both
 * loaders are React-cache()d, so this shares AppShell's JWT check and gym query.
 */
async function OwnerAnalytics() {
  const { user } = await getAuthUser()
  if (!user) return <PostHogProvider app="owner" />
  const { gym } = await getGymCore(user.id)
  const testAccount = gym ? isRecordingExcludedGym(gym.id) : undefined
  return (
    <>
      {!testAccount && <ClarityScript app="owner" />}
      <PostHogProvider
        app="owner"
        userId={user.id}
        gymName={gym?.name}
        label={gym ? `${gym.name} (Owner)` : undefined}
        testAccount={testAccount}
      />
    </>
  )
}

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <SmoothScrollProvider>
      <AppShell>{children}</AppShell>
      <Suspense fallback={null}>
        <OwnerAnalytics />
      </Suspense>
    </SmoothScrollProvider>
  )
}
