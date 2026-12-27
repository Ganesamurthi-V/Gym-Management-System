'use client'

/**
 * Finished workouts that the server has not confirmed yet.
 *
 * A session is written to the phone BEFORE it is sent and removed only on confirmation, so leaving the
 * page, closing the app or a dead connection cannot lose it. Sending again is safe: the server keeps one
 * row per client_id. Entries are kept per signed-in member, so a shared phone never sends one member's
 * workout under another's login.
 */

import { useSyncExternalStore } from 'react'
import posthog from 'posthog-js'
import toast from 'react-hot-toast'
import { api, GymFlowAPIError } from '@/lib/api/client'

export type WorkoutPayload = {
  client_id: string
  program_name: string
  day_label: string
  started_at: string
  duration_seconds: number
  exercises: { name: string; sets: { reps: number | null; weight_kg: number | null; done: boolean }[] }[]
}

export type OutboxEntry = {
  payload: WorkoutPayload
  sending: boolean
  /** Why the last try failed; null while the first try is still on its way. */
  error: string | null
}

const PREFIX = 'gf-unsaved-workouts:'
const NOT_SENT = 'The app was closed before this was saved.'
const EMPTY: OutboxEntry[] = []

let owner = ''
/** False when the phone refused to store them: they are then lost if the app is closed. */
let stored = true
let entries: OutboxEntry[] = EMPTY
const listeners = new Set<() => void>()
const savedIds = new Set<string>()
const savedListeners = new Set<() => void>()
const inFlight = new Map<string, Promise<boolean>>()

/** `removed`: the client_id being dropped on purpose (saved or discarded). */
function set(next: OutboxEntry[], removed?: string) {
  entries = next
  try {
    // Another open tab of the app may have stored workouts this one never saw: keep them.
    const others = (JSON.parse(localStorage.getItem(PREFIX + owner) ?? '[]') as WorkoutPayload[])
      .filter((p) => p.client_id !== removed && !next.some((e) => e.payload.client_id === p.client_id))
    const all = [...others, ...next.map((e) => e.payload)]
    if (all.length === 0) localStorage.removeItem(PREFIX + owner)
    else localStorage.setItem(PREFIX + owner, JSON.stringify(all))
    stored = true
  } catch { stored = false }
  listeners.forEach((l) => l())
}

/** What is true about an unsent workout: whether it survives closing the app. */
export const unsentKeptText = (): string =>
  stored ? 'It is kept on this phone.' : 'This phone could not store it, so keep the app open.'

const notSentText = (err: unknown): string =>
  err instanceof GymFlowAPIError && err.status > 0 && err.code !== 'UNKNOWN' ? err.message
    : err instanceof GymFlowAPIError && err.status > 0 && err.status < 502 ? 'Could not save. Please try again.'
      : 'Could not connect. Check your internet and try again.'

export const isOutboxOf = (memberId: string): boolean => owner === memberId

/** Load what this member still has unsent. Safe to call repeatedly. */
export function openOutbox(memberId: string): void {
  if (memberId === owner) return
  owner = memberId
  entries = EMPTY
  try {
    const kept = JSON.parse(localStorage.getItem(PREFIX + owner) ?? '[]') as WorkoutPayload[]
    entries = kept
      .filter((p) => p?.client_id && Array.isArray(p.exercises))
      .map((payload) => ({ payload, sending: inFlight.has(payload.client_id), error: inFlight.has(payload.client_id) ? null : NOT_SENT }))
  } catch { /* unreadable or blocked storage */ }
  listeners.forEach((l) => l())
}

const patch = (id: string, fields: Partial<OutboxEntry>) =>
  set(entries.map((e) => (e.payload.client_id === id ? { ...e, ...fields } : e)))

/** Resolves true once the server has it. Never rejects; a failure stays in the outbox. */
export function saveWorkout(payload: WorkoutPayload): Promise<boolean> {
  const id = payload.client_id
  const running = inFlight.get(id)
  if (running) return running

  const known = entries.some((e) => e.payload.client_id === id)
  if (known) patch(id, { sending: true })
  else set([...entries, { payload, sending: true, error: null }])

  const sentFor = owner
  const request = api
    // The server refuses this if someone else has signed in since (a tab left open on a shared phone).
    .post('/api/member/workout-sessions', payload, sentFor ? { 'X-Workout-Owner': sentFor } : undefined)
    .then(() => {
      savedIds.add(id)
      if (sentFor === owner) set(entries.filter((e) => e.payload.client_id !== id), id)
      posthog.capture('workout_session_saved', {
        duration_seconds: payload.duration_seconds,
        exercise_count: payload.exercises.length,
        completed_set_count: payload.exercises.reduce((n, ex) => n + ex.sets.filter((s) => s.done).length, 0),
      })
      savedListeners.forEach((l) => l())
      return true
    })
    .catch((err: unknown) => {
      if (sentFor === owner) patch(id, { sending: false, error: notSentText(err) })
      toast.error(`Your workout is not saved yet. ${unsentKeptText()} Tap Retry.`)
      return false
    })
    .finally(() => inFlight.delete(id))
  inFlight.set(id, request)
  return request
}

export function discardWorkout(clientId: string): void {
  set(entries.filter((e) => e.payload.client_id !== clientId), clientId)
}

export const isWorkoutSaved = (clientId: string): boolean => savedIds.has(clientId)

export const unsentWorkouts = (): OutboxEntry[] => entries

export function onWorkoutSaved(listener: () => void): () => void {
  savedListeners.add(listener)
  return () => { savedListeners.delete(listener) }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useUnsentWorkouts(): OutboxEntry[] {
  return useSyncExternalStore(subscribe, unsentWorkouts, () => EMPTY)
}
