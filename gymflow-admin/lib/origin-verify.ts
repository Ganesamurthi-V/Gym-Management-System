/**
 * Origin verification: rejects requests that did not come through our CloudFront distribution.
 * Copy of the main app's lib/origin-verify.ts (separate project, nothing is imported across).
 *
 * SST leaves the Lambda Function URLs publicly invokable. The CloudFront viewer function adds
 * `x-gf-origin-verify: <secret>` (infra/sst.admin.config.ts) and proxy.ts calls this first.
 *
 * Opt-in: with `ORIGIN_VERIFY_SECRET` unset or empty nothing is checked. `ORIGIN_VERIFY_SECRET_PREVIOUS` stays
 * accepted during a rotation. Import-free: the proxy may run on Edge, where node `crypto` is unavailable.
 * Never log either value.
 */
export const ORIGIN_VERIFY_HEADER = 'x-gf-origin-verify'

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
  let ok = false
  for (const s of accepted) if (constantTimeEqual(given, s)) ok = true
  return !ok
}
