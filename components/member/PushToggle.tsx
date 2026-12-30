'use client'

import { SwitchRow } from '@/app/m/profile/SwitchRow'
import { usePushState } from '@/lib/push/usePushState'

// Only the states a member has to do something about are explained.
const LOCKED_TEXT = {
  denied: 'Blocked in your browser settings',
  'ios-needs-install': 'Add GymFlow to your Home Screen first',
} as const

/** Account row. The position follows the re-read device state, so a refused permission snaps back. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const { state, busy, error, enable, disable } = usePushState(publicKey)
  if (state === null || state === 'unsupported') return null

  const on = state === 'on'
  const locked = state === 'denied' || state === 'ios-needs-install'

  return (
    <div>
      <SwitchRow
        title="Notifications on this phone"
        hint={locked ? LOCKED_TEXT[state] : undefined}
        checked={on}
        busy={busy}
        disabled={busy || locked}
        onToggle={() => (on ? disable() : enable())}
      />
      {error && <p role="alert" className="animate-soft-fade pb-2 text-sm text-red-600">{error}</p>}
    </div>
  )
}
