import { BottomNav } from './BottomNav'
import { MemberDataWarmer } from './MemberDataWarmer'
import { CheckoutResume } from './CheckoutResume'

export function MemberShell({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div data-member-app className="min-h-dvh bg-surface-secondary pt-safe-top">
      <main className="min-h-dvh w-full bg-surface-secondary pb-[calc(var(--bottom-nav-height)+var(--pwa-safe-bottom)+1.25rem)]">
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
