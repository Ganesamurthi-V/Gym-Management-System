import type { Metadata, Viewport } from 'next'
import { redirect } from 'next/navigation'
import { Lock } from 'lucide-react'
import { DialRing } from '@/components/member/DialRing'
import { MemberShell } from '@/components/member/MemberShell'
import { SessionLifecycle } from '@/components/member/SessionLifecycle'
import { getMemberAccessState } from '@/lib/member/member-data'
import { getAuthUser } from '@/lib/dal'
import { roleFromClaims } from '@/lib/auth/roles'
import { OWNER_HOME } from '@/lib/protected-routes'
import { MEMBER_SUSPENDED_LOGIN } from '@/lib/member/redirect'
import { PushSync } from '@/components/member/PushSync'
import { isPushConfigured } from '@/lib/push/config'
import { ClarityScript } from '@/components/analytics/ClarityScript'
import { PostHogProvider } from '@/components/analytics/PostHogProvider'
import { isRecordingExcludedGym } from '@/lib/analytics-exclusions'
import { formatMemberId } from '@/types'

/**
 * Member experience layout — also the authorization boundary for every
 * `/m/*` route.
 *
 * The middleware verifies the JWT signature locally (~1ms) and enforces the
 * role claim, but it no longer asks the database whether the user is a linked
 * member, because that cost a serial ~300ms round trip on every navigation.
 * That check happens here instead, where the member row is being loaded anyway.
 *
 * `getMemberWithGym()` is wrapped in React `cache()`, so this call and the one
 * inside the page below it share a single database round trip — the check is
 * free.
 *
 * A signed-in user who is not a linked member is sent back to login with the
 * same `error=not_member` signal the middleware used to produce. Middleware
 * clears the stale session when it sees that state on `/auth/*`, so this cannot
 * loop: it declines to bounce non-members back to /m/home.
 */
export const metadata: Metadata = {
  applicationName: 'GymFlow Member',
  title: {
    default: 'GymFlow Member',
    template: '%s — GymFlow Member',
  },
  description: 'Your gym membership, workouts, and progress — all in one place.',
  manifest: '/manifest-member.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'GymFlow',
  },
  formatDetection: { telephone: false },
  // Every /m/* route is a member's private data. `robots.ts` disallows /m/;
  // this is the directive that guarantees exclusion from the index.
  robots: {
    index: false,
    follow: false,
  },
}

/**
 * `viewportFit: 'cover'` is scoped to the member subtree on purpose. The member
 * shell pads itself with `env(safe-area-inset-*)`, so drawing edge-to-edge is
 * correct there. The owner console has a sticky header pinned to `top-0` that
 * would slide under the status bar in standalone mode, so it keeps the default.
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Theme-aware browser chrome; colorScheme is set at runtime by the app's
  // ThemeProvider on <html>, so it must not be hard-locked to light here.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#17181A' },
    { media: '(prefers-color-scheme: dark)', color: '#1A1B1E' },
  ],
}

export default async function MemberLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const access = await getMemberAccessState()

  if (access.state === 'not_member') {
    /**
     * Two very different situations land here, so they get different exits.
     * Both extra reads happen ONLY on this failure path, so the happy path
     * still costs exactly one database round trip.
     */
    const { user } = await getAuthUser()

    // A gym owner who reached a member URL — send them to their own console
    // rather than to a login page that would look broken to them.
    if (user && roleFromClaims(user) !== 'member') redirect(OWNER_HOME)

    // A genuinely unlinked account: back to login, which clears the session.
    redirect('/auth/login?role=member&error=not_member')
  }

  // Blocked by the owner. The login page says so and clears the session.
  if (access.state === 'suspended') redirect(MEMBER_SUSPENDED_LOGIN)

  // Plan gate: Free gyms have no member app and trial gyms cover their first 50 members. Fresh
  // read, fails closed. This only renders the notice; the data itself is withheld by the gated
  // getMemberWithGym(), since pages render in parallel with this layout and client-side
  // navigation skips it.
  if (access.state === 'blocked') {
    return (
      <main data-member-app className="flex min-h-dvh flex-col items-center justify-center bg-hero px-8 py-8 text-center">
        <DialRing value={0} size={148} label="Not available">
          <Lock aria-hidden="true" className="h-12 w-12" strokeWidth={1.75} />
        </DialRing>
        <h1 className="mt-7 max-w-sm text-balance text-[26px] font-semibold leading-[33px] tracking-[-0.015em] text-white">
          The member app is not on your gym&apos;s plan
        </h1>
        <p className="mt-2.5 max-w-sm text-[17px] leading-[25px] text-hero-muted">
          Please ask your gym owner to upgrade the plan.
        </p>
      </main>
    )
  }

  const { user } = await getAuthUser()
  const { member, gym } = access.data
  const testAccount = isRecordingExcludedGym(member.gym_id)

  return (
    <>
      <SessionLifecycle />
      {isPushConfigured() && <PushSync />}
      <MemberShell memberId={user?.id}>{children}</MemberShell>
      {!testAccount && <ClarityScript app="member" />}
      <PostHogProvider
        app="member"
        userId={user?.id}
        gymName={gym.name}
        label={`${gym.name} (Member ${formatMemberId(member.member_number)})`}
        testAccount={testAccount}
      />
    </>
  )
}
