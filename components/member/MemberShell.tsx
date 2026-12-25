import { BottomNav } from './BottomNav'
import { MemberDataWarmer } from './MemberDataWarmer'
import { CheckoutResume } from './CheckoutResume'
import { UnsavedWorkouts } from './UnsavedWorkouts'

export function MemberShell({ children, memberId }: Readonly<{ children: React.ReactNode; memberId?: string }>) {
  return (
    <div className="min-h-dvh bg-slate-50 pt-safe-top">
      <main className="mx-auto min-h-dvh w-full max-w-lg bg-surface pb-[calc(var(--bottom-nav-height)+0.75rem+var(--pwa-safe-bottom)+1rem)] shadow-sm">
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
