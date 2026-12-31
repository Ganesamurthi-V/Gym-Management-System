'use client'

import toast from 'react-hot-toast'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { unwrapAction } from '@/lib/optimistic/errors'
import { setLeaderboardVisibility } from './actions'
import { SwitchRow } from './SwitchRow'

/**
 * "Show me on the gym leaderboard" switch.
 *
 * Optimistic: the switch moves on tap and rolls back with a toast if the save
 * fails, because on 4G the round trip is long enough that a switch which waits
 * looks broken and gets tapped twice.
 */
export function LeaderboardVisibilitySwitch({ initialVisible }: { initialVisible: boolean }) {
  const { value: visible, mutate, isPending } = useOptimistic(initialVisible)
  const saving = isPending('visibility')

  function toggle() {
    const next = !visible
    // The hook refreshes afterwards: the Router Cache would keep showing the old state for 180 s.
    void mutate({
      key: 'visibility',
      apply: () => next,
      serverAction: true,
      commit: async () => unwrapAction(await setLeaderboardVisibility(next)),
      confirm: (result) => () => (result.success ? result.visible : next),
      onSuccess: () => { toast.success(next ? 'You are shown on the leaderboard' : 'You are hidden from the leaderboard') },
    })
  }

  return (
    <SwitchRow
      title="Show me on the leaderboard"
      hint={visible ? undefined : 'You are hidden from other members. You can still see your own rank.'}
      checked={visible}
      busy={saving}
      onToggle={toggle}
    />
  )
}
