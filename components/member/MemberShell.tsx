import { BottomNav } from './BottomNav'
import { MemberDataWarmer } from './MemberDataWarmer'
import { CheckoutResume } from './CheckoutResume'
import { UnsavedWorkouts } from './UnsavedWorkouts'

export function MemberShell({ children, memberId }: Readonly<{ children: React.ReactNode; memberId?: string }>) {
  return (
    <div data-member-app className="member-motion min-h-dvh bg-surface-secondary pt-safe-top">
      <main className="min-h-dvh w-full bg-surface-secondary pb-[calc(var(--bottom-nav-height)+var(--pwa-safe-bottom)+1.25rem)]">
        {memberId && <UnsavedWorkouts memberId={memberId} />}
        {children}
      </main>
      <BottomNav />
      {/* Warms the Router Cache after paint. Renders nothing. */}
      <MemberDataWarmer />
      {/* Back to the checkout if the app was closed mid-payment. Renders nothing. */}
      <CheckoutResume />
    </div>
  )
}
