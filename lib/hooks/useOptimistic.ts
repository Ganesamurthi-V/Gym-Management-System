'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { useRefresh } from '@/lib/hooks/useRefresh'
import { applyPatches, dropPatch, isKeyPending, settlePatch, type Patch } from '@/lib/optimistic/core'
import { optimisticErrorMessage, whenReachable } from '@/lib/optimistic/errors'
import { refreshRunning, refreshesDone } from '@/lib/net/resilientRefresh'

export type OptimisticChange<T, R> = {
  /** One change at a time per key; a second tap while the first is saving is ignored. */
  key: string
  /** Shown immediately. Must be idempotent, see `Patch.apply`. */
  apply: (value: T) => T
  /** The real save. Must THROW on failure (server actions: wrap in `unwrapAction`). */
  commit: () => Promise<R>
  /** Set when `commit` calls a server action, see `ACTION_LOST_AFTER_MS`. */
  serverAction?: boolean
  /** Replace the guess with what the server stored. */
  confirm?: (result: R) => (value: T) => T
  onSuccess?: (result: R) => void
  /**
   * Runs after the rollback: reopen the form with the user's input still in it. Return true
   * when the error is already shown there, otherwise it is shown as a toast.
   */
  onRollback?: (err: unknown) => boolean | void
}

type Store = {
  patches: Patch<any>[]
  listeners: Set<() => void>
  /** Mounted components showing this store. */
  viewers: number
  /** Two taps in the same frame both see the old `patches`, so the lock is a plain Set. */
  inFlight: Set<string>
  /** Called when the last viewer unmounts. */
  onLeave: Set<() => void>
}

const createStore = (): Store => ({ patches: [], listeners: new Set(), viewers: 0, inFlight: new Set(), onLeave: new Set() })

const sharedStores = new Map<string, Store>()

function sharedStore(scope: string): Store {
  let store = sharedStores.get(scope)
  if (!store) sharedStores.set(scope, (store = createStore()))
  return store
}

function setPatches(store: Store, patches: Patch<any>[]) {
  store.patches = patches
  store.listeners.forEach((l) => l())
}

let nextId = 0

// The screen already shows the change as done, so closing the tab before it reached the server
// would lose it silently. The browser's own "leave site?" prompt is the only way to say so.
let unsaved = 0
const warnBeforeLeaving = (e: BeforeUnloadEvent) => e.preventDefault()
function trackUnsaved(delta: 1 | -1) {
  unsaved += delta
  if (unsaved === 1 && delta === 1) window.addEventListener('beforeunload', warnBeforeLeaving)
  if (unsaved === 0) window.removeEventListener('beforeunload', warnBeforeLeaving)
}

const NO_PATCHES: Patch<any>[] = []

/**
 * Next.js never settles a server action's promise if the user navigates while it runs (its
 * router queue discards the action, though the server still completes it). Without this the
 * change would show as saving, and stay locked, until a full reload. So once the page is left
 * the change is let go after this long, and the page loads the truth when it is reopened.
 */
const ACTION_LOST_AFTER_MS = 10_000

/**
 * The same queue can also drop an action before it is ever sent, with the user still on the page
 * (see `useRefresh`). Past this it is treated as a lost connection: undone, said so, and refreshed.
 */
const ACTION_TIMEOUT_MS = 30_000

/**
 * Optimistic state over a server value (a prop from a Server Component).
 *
 *   const { value: notices, mutate, isPending } = useOptimistic(serverNotices)
 *   mutate({
 *     key: n.id,
 *     apply: (list) => patchById(list, n.id, { isActive: false }),
 *     commit: () => api.patch(`/api/notices/${n.id}`, { is_active: false }),
 *   })
 *
 * Success keeps the change on screen and refreshes the route, so there is no flicker.
 * Failure drops only that change, says why, and refreshes too: after a dropped connection
 * the server may have saved it anyway, and only the server knows.
 *
 * `scope` shares the changes between pages, for a change made on one page and shown on another
 * (delete a member on the detail page, go straight to the list). Every user of a scope must
 * pass the same shape of value. A page that only starts the change uses `useOptimisticMutate`.
 *
 * Not for actions whose outcome only the server or a third party can decide (login, OTP,
 * online payments, sending WhatsApp messages). Those show a pending state instead of a
 * success that may be false.
 *
 * `refreshAfterMs` is for a screen that saves many small changes in a row (the kiosk): the refresh
 * waits this long after the first save, so one covers them all. `confirm` must already show the result.
 */
export function useOptimistic<T>(serverValue: T, scope?: string, { refreshAfterMs = 0 }: { refreshAfterMs?: number } = {}) {
  const [ownStore] = useState(createStore)
  const store = scope ? sharedStore(scope) : ownStore
  const [refreshing, refresh] = useRefresh()

  const subscribe = useCallback((onChange: () => void) => {
    store.listeners.add(onChange)
    store.viewers += 1
    return () => {
      store.listeners.delete(onChange)
      store.viewers -= 1
      if (store.viewers === 0) store.onLeave.forEach((l) => l())
    }
  }, [store])
  const patches = useSyncExternalStore<Patch<T>[]>(subscribe, () => store.patches, () => NO_PATCHES)

  const value = useMemo(() => applyPatches(serverValue, patches), [serverValue, patches])

  // A confirmed change stays on screen until OUR refresh, started after the save, has landed
  // (the new props commit together with `refreshing` going false). A poll's refresh does not
  // count: it may have started before the save and still carry the old data.
  const covered = useRef<{ ids: number[]; started: boolean } | null>(null)
  /** When the refresh waiting for `refreshAfterMs` is due. */
  const dueAt = useRef<number | null>(null)
  useEffect(() => {
    if (covered.current) {
      if (refreshing) covered.current.started = true
      else if (covered.current.started) {
        const { ids } = covered.current
        covered.current = null
        setPatches(store, store.patches.filter((p) => !ids.includes(p.id)))
      }
      return
    }
    const ids = patches.filter((p) => p.status === 'settled').map((p) => p.id)
    if (ids.length === 0) return
    const start = () => {
      dueAt.current = null
      covered.current = { ids, started: false }
      refresh()
    }
    if (refreshAfterMs === 0) { start(); return }
    // Counted from the first save, not restarted by each one: a steady queue would put it off for ever.
    dueAt.current ??= Date.now() + refreshAfterMs
    const timer = setTimeout(start, dueAt.current - Date.now())
    return () => clearTimeout(timer)
  }, [patches, refreshing, refresh, store, refreshAfterMs])

  // Left before that refresh was due: other pages are still in the Router Cache without these changes.
  useEffect(() => () => { if (dueAt.current !== null) refresh() }, [refresh])

  const mutate = useMutate<T>(store)
  const isPending = useCallback((key: string) => isKeyPending(patches, key), [patches])

  return { value, mutate, isPending, anyPending: patches.some((p) => p.status === 'pending') }
}

/** Start a change that another page shows, see `scope` on `useOptimistic`. */
export function useOptimisticMutate<T>(scope: string) {
  return useMutate<T>(sharedStore(scope))
}

function useMutate<T>(store: Store) {
  const router = useRouter()

  /** Resolves true when saved, false when it was rolled back or ignored. Never rejects. */
  return useCallback(async function mutate<R>(change: OptimisticChange<T, R>): Promise<boolean> {
    if (store.inFlight.has(change.key)) return false
    store.inFlight.add(change.key)
    trackUnsaved(1)
    const id = ++nextId
    setPatches(store, [...store.patches, { id, key: change.key, apply: change.apply, status: 'pending' }])

    let open = true
    const release = () => {
      if (!open) return
      open = false
      store.inFlight.delete(change.key)
      store.onLeave.delete(onLeave)
      trackUnsaved(-1)
    }
    const onLeave = () => setTimeout(() => {
      if (!open) return
      release()
      setPatches(store, dropPatch(store.patches, id))
      router.refresh()
    }, ACTION_LOST_AFTER_MS)
    if (change.serverAction) store.onLeave.add(onLeave)

    let result: R
    try {
      result = await (change.serverAction
        ? Promise.race([refreshRunning() ? refreshesDone().then(() => {
            // Already undone on screen, so it must not be sent any more.
            if (!open) throw new TypeError('Server action given up')
            return change.commit()
          }) : change.commit(), new Promise<never>((_, reject) => setTimeout(() => {
            if (open) reject(new TypeError('Server action never settled'))
          }, ACTION_TIMEOUT_MS))])
        : change.commit())
    } catch (err) {
      release()
      setPatches(store, dropPatch(store.patches, id))
      if (!change.onRollback?.(err)) toast.error(optimisticErrorMessage(err))
      void whenReachable(err).then(() => router.refresh())
      return false
    }
    release()

    if (store.viewers > 0) {
      setPatches(store, settlePatch(store.patches, id, change.confirm?.(result)))
    } else {
      // Nobody is showing it (the user moved on). Clear the Router Cache so the page is
      // fetched fresh, with the change in it, when they come back.
      setPatches(store, dropPatch(store.patches, id))
      router.refresh()
    }
    change.onSuccess?.(result)
    return true
  }, [router, store])
}
