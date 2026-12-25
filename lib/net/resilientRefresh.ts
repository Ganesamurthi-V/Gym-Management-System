/**
 * Keep the page when a background refresh fails.
 *
 * When `router.refresh()` cannot read its response (connection dropped, a 502 page, a reply cut off
 * half way) Next.js loads the whole page again (fetchServerResponse returns the URL as the answer). On
 * patchy 4G that replaced the app with the browser's error page and lost whatever was being typed.
 * Polls, and the refresh after every save, run all the time, so this is easy to hit.
 *
 * Here the same request waits and is sent again until it is answered. Only refreshes are touched:
 * a tapped link that cannot load still shows the offline page.
 */
const MAX_WAIT_MS = 15_000
/** On a stalled link a request can stay unanswered for minutes, and everything else waits behind it. */
const ANSWER_TIMEOUT_MS = 45_000

function withTimeout<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new TypeError('No answer')), ANSWER_TIMEOUT_MS)
    work.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

export function isRefresh(input: RequestInfo | URL, init?: RequestInit): boolean {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  // Next marks the part of the page it wants again with 'refetch'; navigations and prefetches have no marker.
  return headers.get('rsc') === '1' && (headers.get('next-router-state-tree') ?? '').includes('refetch')
}

/** A refresh that has not been answered yet. `outcome` is that of the attempt running now, or of the next one. */
type Running = { page: string; wake: () => void; outcome: Promise<boolean>; report: (ok: boolean) => void }
const running = new Set<Running>()

function nextAttempt(r: Running) {
  r.outcome = new Promise((resolve) => { r.report = resolve })
}

/** Resolves when the browser says it is back online, when a save wants the queue, or after `ms`. */
function pause(r: Running, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); window.removeEventListener('online', done); r.wake = () => {}; resolve() }
    const timer = setTimeout(done, ms)
    window.addEventListener('online', done)
    r.wake = done
  })
}

/** Next.js drops the refresh of a page the user has left, so nothing waits for that one. */
const current = () => [...running].find((r) => r.page === window.location.href)

/** True while a server action would have to wait for a refresh. */
export const refreshRunning = () => current() !== undefined

/**
 * Call before a server action. Next.js runs refreshes and server actions one at a time, so an action
 * started while a refresh is being retried would be sent much later, after the screen had already said
 * it failed. This retries the refresh at once and throws, with nothing sent, if the server is out of reach.
 */
export async function refreshesDone(): Promise<void> {
  let failed = 0
  for (let r = current(); r; r = current()) {
    r.wake()
    if (!(await r.outcome) && ++failed === 2) throw new TypeError('Server out of reach')
    // Next.js starts the refresh it had queued behind this one, if any.
    await new Promise((resolve) => setTimeout(resolve))
  }
}

export function resilientRefresh(send: typeof fetch): typeof fetch {
  return async (input, init) => {
    if (!isRefresh(input, init)) return send(input, init)
    const page = window.location.href
    // The user moved on or is closing the page: Next.js ignores this answer, so stop asking.
    const unwanted = () => init?.signal?.aborted || window.location.href !== page

    const r: Running = { page, wake: () => {}, outcome: Promise.resolve(true), report: () => {} }
    nextAttempt(r)
    running.add(r)
    try {
      for (let wait = 1_000; ; wait = Math.min(wait * 2, MAX_WAIT_MS)) {
        try {
          const res = await withTimeout(send(input, init))
          if (res.redirected) return res
          // 502 and up is a gateway, not our app.
          if (res.status < 502 || unwanted()) {
            // Read it to the end here, so a connection lost half way is retried too.
            return new Response(await withTimeout(res.arrayBuffer()), { status: res.status, statusText: res.statusText, headers: res.headers })
          }
        } catch (err) {
          if (unwanted()) throw err
        }
        r.report(false)
        nextAttempt(r)
        await pause(r, wait)
      }
    } finally {
      running.delete(r)
      r.report(true)
    }
  }
}
