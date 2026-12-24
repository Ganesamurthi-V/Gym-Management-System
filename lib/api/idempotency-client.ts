import { GymFlowAPIError } from '@/lib/api/client'

interface Submission {
  fingerprint: string
  key: string
  /** Set while we do not know what became of this try: the body to ask about. */
  unanswered?: string
  /** A different try before this one that is still unanswered. It must be cleared up first. */
  earlier?: Submission
}

export type IdempotencySlot = { current: Submission | null }

/**
 * One UUID per submission, reused only when the SAME payload is retried (a
 * double tap or a retry after a dropped connection). Changing the amount, member
 * etc. mints a new key, so a genuinely different payment is never mistaken for a
 * duplicate. The slot is emptied once a response arrives.
 */
export function idempotencyKeyFor(slot: IdempotencySlot, payload: unknown): string {
  const fingerprint = JSON.stringify(payload)
  const last = slot.current
  if (!last || last.fingerprint !== fingerprint) {
    slot.current = { fingerprint, key: crypto.randomUUID(), earlier: last?.unanswered ? last : last?.earlier }
  }
  return slot.current!.key
}

/** The form was opened afresh: what is sent next is a new submission, even if it looks like the last one. */
export function newSubmission(slot: IdempotencySlot): void {
  const last = slot.current
  // An unanswered try is still asked about first, so it cannot be recorded next to its repeat unnoticed.
  slot.current = last && (last.unanswered || last.earlier) ? { ...last, fingerprint: '' } : null
}

/**
 * False for a gateway answer (502, 504, ...): our route may have saved the change and only its reply
 * was lost, so the retry must carry the same key or the money would be recorded twice. Also false for 425,
 * our server's own "the first try has not finished".
 */
export const outcomeKnown = (status: number): boolean => status > 0 && status < 502 && status !== 425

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

async function send(path: string, body: string, headers: Record<string, string>, signal?: AbortSignal): Promise<Response> {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', ...headers },
    body,
    signal,
  })
  // Read to the end here: a "saved" reply cut off half way was taken for a failure by whoever parsed it later.
  const text = await res.text()
  return new Response(text || null, { status: res.status })
}

/** Waits before each question; a first try that is still running gets about 10 seconds to finish. */
const ASK_AFTER_MS = [0, 1000, 3000, 6000]
const ASK_TIMEOUT_MS = 8000

/**
 * Ask our server what became of a try whose reply was lost. Answers "already saved" (409) or "not saved, and it
 * never will be" (410). Throws when nobody can say yet.
 */
async function askOutcome(path: string, attempt: Submission): Promise<Response> {
  for (const wait of ASK_AFTER_MS) {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
    if (navigator.onLine === false) break
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), ASK_TIMEOUT_MS)
    try {
      const res = await send(path, attempt.unanswered!, { 'Idempotency-Key': attempt.key, 'Idempotency-Check': '1' }, abort.signal)
      if (res.ok || res.status === 410 || await isDuplicateResponse(res)) return res
    } catch {
      // Still no connection: ask again.
    } finally {
      clearTimeout(timer)
    }
  }
  throw new GymFlowAPIError(0, 'OUTCOME_UNKNOWN',
    'The connection dropped, so we cannot tell if this was saved. When you are back online, tap save again. It will not be saved twice.')
}

/**
 * POST to an Idempotency-Key route, never leaving the owner with a guess. Telling them "not saved" about a payment
 * that was saved made them enter it again, in another payment mode, and it was recorded twice.
 * `fingerprint` is what makes two submissions the same one, when that is not the body itself.
 */
export async function postSettled(slot: IdempotencySlot, path: string, payload: unknown, fingerprint: unknown = payload): Promise<Response> {
  const key = idempotencyKeyFor(slot, fingerprint)
  const attempt = slot.current!
  const body = JSON.stringify(payload)
  const release = () => { if (slot.current === attempt) slot.current = null }

  if (attempt.earlier) {
    const answer = await askOutcome(path, attempt.earlier)
    attempt.earlier = undefined
    if (answer.status !== 410) {
      release()
      throw new GymFlowAPIError(409, 'EARLIER_SAVED',
        'Your earlier try was saved after all, so this one was not sent. Check the list, then save again only if you need both.')
    }
  }

  // Without a connection nothing leaves the phone, so there is nothing to ask about.
  if (navigator.onLine === false && !attempt.unanswered) {
    release()
    throw new GymFlowAPIError(0, 'NETWORK_ERROR', 'Could not connect. Check your internet and try again.')
  }

  const retrying = Boolean(attempt.unanswered)
  let res: Response | null = null
  try { res = await send(path, body, { 'Idempotency-Key': key }) } catch { /* asked below */ }
  if (!res || !outcomeKnown(res.status)) {
    attempt.unanswered = body
    res = await askOutcome(path, attempt)
  } else if (retrying && !res.ok && res.status !== 409) {
    // Signed out, too many requests, ...: refused before the key was looked at, so the first try is still open.
    return res
  }
  release()
  return res
}

/** `postSettled` for callers that only need the data. Returns null when an earlier attempt already saved it. */
export async function postOnce<T>(slot: IdempotencySlot, path: string, body: unknown): Promise<T | null> {
  const res = await postSettled(slot, path, body)
  if (await isDuplicateResponse(res)) return null
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new GymFlowAPIError(res.status, json?.error?.code ?? 'UNKNOWN', json?.error?.message ?? `HTTP ${res.status}`)
  return json as T
}
