/**
 * Rules for the optimistic money screens (dues, payments, renewals), free of React so they are unit tested.
 * All amounts are whole rupees.
 */
import { GymFlowAPIError } from '@/lib/api/client'
import { idempotencyKeyFor, isDuplicateResponse, outcomeKnown } from '@/lib/api/idempotency-client'
import { patchById, removeById, upsertBy } from '@/lib/optimistic/core'
import type { OwnerRenewalRequest } from '@/types/renewal'

/** What a collection does to a balance, capped at the balance like the database does. Null when there is nothing to record. */
export function planCollection(pending: number, entered: number): { collect: number; newPending: number } | null {
  const collect = Math.min(Math.floor(entered), Math.floor(pending))
  if (!Number.isFinite(collect) || collect <= 0) return null
  return { collect, newPending: Math.floor(pending) - collect }
}

/** Set a member's balance; a cleared member leaves the list. */
export function setBalance<R extends { id: string; pending_amount: number }>(rows: R[], id: string, newPending: number): R[] {
  return newPending > 0 ? patchById(rows, id, { pending_amount: newPending } as Partial<R>) : removeById(rows, id)
}

export function sumPending(rows: { pending_amount: number }[]): number {
  return rows.reduce((sum, r) => sum + r.pending_amount, 0)
}

/** One idempotency slot per member, so two collections in flight cannot overwrite each other's keys. */
export type MoneySlots = Map<string, { current: { fingerprint: string; key: string } | null; newPending: number }>

/**
 * The key for this submission. A retry of the same payload gets the same key AND the balance expected on the
 * first try: if that try was saved and only its response was lost, subtracting the amount again would be wrong.
 */
export function claimMoneyKey(slots: MoneySlots, memberId: string, payload: unknown, newPending: number) {
  const slot = slots.get(memberId) ?? { current: null, newPending }
  const previous = slot.current?.key
  const key = idempotencyKeyFor(slot, payload)
  if (key !== previous) slot.newPending = newPending
  slots.set(memberId, slot)
  return {
    key,
    newPending: slot.newPending,
    /** Call once the outcome is known: the next payment is a new one. */
    release: () => { if (slot.current?.key === key) slot.current = null },
  }
}

/** POST to an Idempotency-Key route. Throws on failure; DUPLICATE_REQUEST means it is already saved. */
export async function postMoney<T>(url: string, payload: unknown, key: string, onResponse: () => void) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'Idempotency-Key': key },
    body: JSON.stringify(payload),
  })
  if (outcomeKnown(res.status)) onResponse()
  // Clones the body, so it must run before res.json().
  if (await isDuplicateResponse(res)) return { duplicate: true as const, data: null }
  const body = await res.json().catch(() => null)
  if (!res.ok || !body?.success) {
    const error = body?.error
    throw new GymFlowAPIError(
      res.status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? (typeof error === 'string' ? error : `HTTP ${res.status}`),
    )
  }
  return { duplicate: false as const, data: body.data as T }
}

export type RenewalLists = { pending: OwnerRenewalRequest[]; reviewed: OwnerRenewalRequest[] }

/** Move a request from Pending to the top of Reviewed. */
export function decideRequest(
  lists: RenewalLists,
  req: OwnerRenewalRequest,
  decision: { status: 'approved' | 'rejected'; reviewedAt: string; rejectReason?: string },
): RenewalLists {
  return {
    pending: removeById(lists.pending, req.id),
    reviewed: upsertBy(lists.reviewed, { ...req, ...decision }),
  }
}
