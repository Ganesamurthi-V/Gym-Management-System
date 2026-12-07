import type { Metadata } from 'next'
import { SmoothScrollProvider } from '@/components/providers/SmoothScrollProvider'
import AppShell from '@/components/layout/AppShell'
import { ClarityScript } from '@/components/analytics/ClarityScript'
import { PostHogProvider } from '@/components/analytics/PostHogProvider'
import { getAuthUser } from '@/lib/dal'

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

export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  // getAuthUser is React-cache()d, so this shares the JWT check with the pages beneath.
  const { user } = await getAuthUser()
  return (
    <SmoothScrollProvider>
      <AppShell>{children}</AppShell>
      <ClarityScript app="owner" />
      <PostHogProvider app="owner" userId={user?.id} />
    </SmoothScrollProvider>
  )
}
