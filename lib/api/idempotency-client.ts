import type { MutableRefObject } from 'react'
import { api, GymFlowAPIError } from '@/lib/api/client'

/**
 * One UUID per submission, reused only when the SAME payload is retried (a
 * double tap or a retry after a dropped connection). Changing the amount, member
 * etc. mints a new key, so a genuinely different payment is never mistaken for a
 * duplicate. Callers reset the ref to null once a response arrives.
 */
export type IdempotencySlot = MutableRefObject<{ fingerprint: string; key: string } | null>

export function idempotencyKeyFor(slot: IdempotencySlot, payload: unknown): string {
  const fingerprint = JSON.stringify(payload)
  if (!slot.current || slot.current.fingerprint !== fingerprint) {
    slot.current = { fingerprint, key: crypto.randomUUID() }
  }
  return slot.current.key
}

/**
 * False for a gateway answer (502, 504, ...): our route may have saved the change and only its reply
 * was lost, so the retry must carry the same key or the money would be recorded twice.
 */
export const outcomeKnown = (status: number): boolean => status > 0 && status < 502

/** True when the server says this exact submission was already recorded. */
export async function isDuplicateResponse(res: Response): Promise<boolean> {
  if (res.status !== 409) return false
  try {
    const json = await res.clone().json()
    return json?.error?.code === 'DUPLICATE_REQUEST'
  } catch {
    return false
  }
}

/**
 * POST that is safe to retry after a lost response: the key survives only while we have heard
 * nothing certain. Returns null when the server says an earlier attempt already saved it.
 */
export async function postOnce<T>(slot: IdempotencySlot, path: string, body: unknown): Promise<T | null> {
  try {
    const res = await api.post<T>(path, body, { 'Idempotency-Key': idempotencyKeyFor(slot, body) })
    slot.current = null
    return res
  } catch (err) {
    if (!(err instanceof GymFlowAPIError) || !outcomeKnown(err.status)) throw err
    slot.current = null
    if (err.code === 'DUPLICATE_REQUEST') return null
    throw err
  }
}
