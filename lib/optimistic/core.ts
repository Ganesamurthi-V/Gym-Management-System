/**
 * lib/optimistic/core.ts
 * ──────────────────────
 * The rules behind optimistic UI, free of React so they are unit tested.
 * Components use `useOptimistic` (lib/hooks/useOptimistic.ts), not this file.
 *
 * Why a list of patches and not "copy the old state, put it back on failure":
 * a copied snapshot is wrong as soon as two changes overlap. Hide notice A, delete
 * notice B, A fails: restoring A's snapshot would bring B back from the dead. Here the
 * server value is never touched. What the user sees is server value + patches, so undoing
 * a change is just dropping its patch, and every other change survives.
 */

export type Patch<T> = {
  id: number
  /** What is being changed (e.g. a row id). One change at a time per key. */
  key: string
  /**
   * Must be idempotent: a background poll can deliver a server value that already contains
   * the change while the patch is still applied. Set absolute values, never increment; add
   * rows with `upsertBy`, never a bare spread.
   */
  apply: (value: T) => T
  /** pending: waiting for the server. settled: confirmed, waiting for fresh server data. */
  status: 'pending' | 'settled'
}

export function applyPatches<T>(server: T, patches: readonly Patch<T>[]): T {
  return patches.reduce((value, patch) => patch.apply(value), server)
}

export function isKeyPending<T>(patches: readonly Patch<T>[], key: string): boolean {
  return patches.some((p) => p.key === key && p.status === 'pending')
}

/** Rollback: the change never happened. Other patches are untouched. */
export function dropPatch<T>(patches: readonly Patch<T>[], id: number): Patch<T>[] {
  return patches.filter((p) => p.id !== id)
}

/**
 * The server confirmed. The patch stays until fresh data arrives, otherwise the old value
 * flashes back between the response and the refresh. `confirmed` swaps the guess for what
 * the server really stored (e.g. a placeholder row for the row with its real id).
 */
export function settlePatch<T>(patches: readonly Patch<T>[], id: number, confirmed?: (value: T) => T): Patch<T>[] {
  return patches.map((p) => (p.id === id ? { ...p, status: 'settled' as const, apply: confirmed ?? p.apply } : p))
}

// ── List helpers for `apply` ────────────────────────────────────────────────

type HasId = { id: string }

/** Set fields on one row. No-op when the row is gone. */
export function patchById<R extends HasId>(rows: R[], id: string, fields: Partial<R>): R[] {
  return rows.map((r) => (r.id === id ? { ...r, ...fields } : r))
}

export function removeById<R extends HasId>(rows: R[], id: string): R[] {
  return rows.filter((r) => r.id !== id)
}

/** Replace the row with the same id, or add it. Safe to apply twice. */
export function upsertBy<R extends HasId>(rows: R[], row: R, where: 'start' | 'end' = 'start'): R[] {
  if (rows.some((r) => r.id === row.id)) return rows.map((r) => (r.id === row.id ? row : r))
  return where === 'start' ? [row, ...rows] : [...rows, row]
}

// ── Placeholder rows ────────────────────────────────────────────────────────

const TEMP_PREFIX = 'optimistic-'
let tempCounter = 0

/** Id for a row the server has not created yet. Never send it to the API. */
export function tempId(): string {
  tempCounter += 1
  return `${TEMP_PREFIX}${tempCounter}`
}

/** True for a row still being created: do not link to it or offer actions on it. */
export function isTempId(id: string): boolean {
  return id.startsWith(TEMP_PREFIX)
}
