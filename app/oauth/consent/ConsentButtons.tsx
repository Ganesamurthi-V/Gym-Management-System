'use client'

import { useFormStatus } from 'react-dom'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { approveConsent, continueConsent, denyConsent } from './actions'

function Submit({ label, primary }: { label: string; primary?: boolean }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn(
        'flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors disabled:opacity-60',
        primary
          ? 'bg-brand-500 text-white hover:bg-brand-600'
          : 'border border-surface-border bg-surface-card text-slate-700 hover:bg-surface-secondary',
      )}
    >
      {pending && primary ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {label}
    </button>
  )
}

/** Both buttons sit in one form so a pending Approve also disables Deny. */
export function ConsentButtons({ authorizationId }: { authorizationId: string }) {
  return (
    <div className="flex flex-col gap-3">
      <form action={approveConsent}>
        <input type="hidden" name="authorization_id" value={authorizationId} />
        <Submit label="Approve" primary />
      </form>
      <form action={denyConsent}>
        <input type="hidden" name="authorization_id" value={authorizationId} />
        <Submit label="Deny" />
      </form>
    </div>
  )
}

/** Already-approved client: one explicit click, never an automatic redirect. */
export function ContinueButton({ authorizationId }: { authorizationId: string }) {
  return (
    <form action={continueConsent}>
      <input type="hidden" name="authorization_id" value={authorizationId} />
      <Submit label="Continue" primary />
    </form>
  )
}
