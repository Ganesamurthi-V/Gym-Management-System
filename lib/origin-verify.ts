/**
 * Origin verification: rejects requests that did not come through our CloudFront distribution.
 *
 * SST leaves the Lambda Function URLs publicly invokable, so anyone who learns one can skip CloudFront, including
 * the viewer function that sets the trusted client-IP header (see lib/client-ip.ts). The viewer function also adds
 * `x-gf-origin-verify: <secret>` (infra/sst.config.ts), and the middleware calls this first.
 *
 * Opt-in: with `ORIGIN_VERIFY_SECRET` unset or empty nothing is checked, so local dev and self-hosting keep working.
 * `ORIGIN_VERIFY_SECRET_PREVIOUS` stays accepted during a rotation. Env is read at call time.
 *
 * Import-free on purpose: middleware runs on Edge, where node `crypto` is unavailable, so the compare is hand-rolled.
 * Never log either value.
 */
export const ORIGIN_VERIFY_HEADER = 'x-gf-origin-verify'

// Compares every character of the longer string, so neither a mismatch position nor a length difference
// shortens the work.
function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length
  const n = Math.max(a.length, b.length)
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

export function originVerifyFailed(headers: Headers): boolean {
  const accepted = [process.env.ORIGIN_VERIFY_SECRET, process.env.ORIGIN_VERIFY_SECRET_PREVIOUS]
    .map((s) => s?.trim() ?? '')
    .filter((s) => s !== '')
  if (accepted.length === 0) return false
  const given = headers.get(ORIGIN_VERIFY_HEADER) ?? ''
  // No early exit: check every accepted secret so timing does not reveal which one matched.
  let ok = false
  for (const s of accepted) if (constantTimeEqual(given, s)) ok = true
  return !ok
}
