'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api/client'
import type { GymEvent } from '@/lib/gamification/events'
import type { Completion, EventsData } from '../utils/optimistic'

export type OwnerEvent = GymEvent & { completionCount: number; pendingRewardCount: number }

/**
 * The owner's events, fetched from our own API on mount.
 *
 * Client-side rather than server-rendered with the rest of the page: events are
 * a secondary card below the leaderboard, and fetching here keeps them off the
 * page's critical path (the Member App page is already the heaviest owner
 * route). `reload` is called after every create / edit / give / delete so the
 * counts ("2 rewards to hand over") never go stale behind the Router Cache.
 */
export function useGymEvents() {
  const [state, setState] = useState<{ events: OwnerEvent[] | null; completions: Record<string, Completion[]> }>({
    events: null,
    completions: {},
  })
  const [error, setError] = useState(false)
  const alive = useRef(true)
  // A list requested before a save must not overwrite what the save returned.
  const latest = useRef(0)
  const loaded = useRef(false)

  const reload = useCallback(async () => {
    const request = ++latest.current
    try {
      const res = await api.get<{ data: { events: OwnerEvent[] } }>('/api/gamification/events')
      if (!alive.current || request !== latest.current) return
      loaded.current = true
      setState(prev => ({ ...prev, events: res.data.events }))
      setError(false)
    } catch {
      if (alive.current) setError(true)
    }
  }, [])

  /** Writes what the server returned into the fetched data. */
  const update = useCallback((change: (data: EventsData) => EventsData) => {
    // Before the first load there is nothing to protect, and dropping that load would leave the card empty.
    if (loaded.current) latest.current++
    setState(prev => {
      const next = change({ events: prev.events ?? [], completions: prev.completions })
      return { events: prev.events && next.events, completions: next.completions }
    })
  }, [])

  useEffect(() => {
    alive.current = true
    void reload()
    return () => {
      alive.current = false
    }
  }, [reload])

  return { events: state.events, completions: state.completions, error, reload, update }
}
