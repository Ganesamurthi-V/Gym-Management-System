import { GymFlowAPIError } from '@/lib/api/client'

const FALLBACK = 'Could not save, so your change was undone. Please try again.'
const OFFLINE = 'Could not connect, so your change was undone. Check your internet and try again.'
/** The request may have arrived although its answer did not. The page refreshes and shows which. */
const DROPPED = 'The connection dropped, so your change may not be saved. Check it, then try again if needed.'

/** A failure message written by our own server action, safe to show as is. */
export class ActionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ActionError'
  }
}

/** Server actions report failure in their result; optimistic commits need it thrown. */
export function unwrapAction<R extends { success?: boolean; ok?: boolean; error?: string }>(result: R): R {
  if (result?.success === true || result?.ok === true) return result
  throw new ActionError(result?.error || FALLBACK)
}

const noAnswer = () => (typeof navigator !== 'undefined' && navigator.onLine === false ? OFFLINE : DROPPED)

/** Only our own messages reach the user. Browser and Next.js internals become plain words. */
export function optimisticErrorMessage(err: unknown): string {
  if (err instanceof ActionError) return err.message
  if (err instanceof GymFlowAPIError) {
    if (err.status === 0) return err.code === 'OUTCOME_UNKNOWN' ? err.message : noAnswer()
    return err.code !== 'UNKNOWN' ? err.message : err.status >= 502 ? noAnswer() : FALLBACK
  }
  // What fetch and server actions throw when the connection drops.
  return err instanceof TypeError ? noAnswer() : FALLBACK
}

/**
 * Resolves once our server can be reached. After a failed save the page must be refreshed, but
 * `router.refresh()` without a connection makes Next.js fall back to a full page load, which
 * replaces the app (and the user's half-filled form) with the browser's offline page.
 */
export async function whenReachable(err: unknown): Promise<void> {
  if (err instanceof GymFlowAPIError && err.status > 0) return
  for (;;) {
    try {
      await fetch('/api/health', { cache: 'no-store' })
      return
    } catch {
      await new Promise<void>((resolve) => {
        const done = () => { window.removeEventListener('online', done); clearTimeout(timer); resolve() }
        const timer = setTimeout(done, 15_000)
        window.addEventListener('online', done)
      })
    }
  }
}
