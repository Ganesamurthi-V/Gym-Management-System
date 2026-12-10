/**
 * Client IP for rate limiting.
 *
 * `x-forwarded-for` is client-controlled (CloudFront appends to a client-sent value). When
 * `TRUSTED_CLIENT_IP_HEADER` names a header that a proxy we control overwrites on every request (the SST
 * CloudFront viewer function sets `x-gf-client-ip`, see infra/sst.config.ts), that header is used instead. It is
 * opt-in because on a deployment without such a proxy the header is just client input. Unset, behaviour is the
 * old x-forwarded-for / x-real-ip fallback, so local dev and self-hosting keep working.
 *
 * Read at call time from process.env (middleware reads its other runtime env the same way).
 * Import-free: middleware (Edge) imports this too.
 */
export function getClientIp(headers: Headers): string | null {
  const trustedName = process.env.TRUSTED_CLIENT_IP_HEADER?.trim()
  if (trustedName) {
    const trusted = headers.get(trustedName)?.trim()
    if (trusted) return trusted
  }
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (forwarded) return forwarded
  return headers.get('x-real-ip')?.trim() || null
}
