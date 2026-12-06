import { safeConsentReturn } from '@/lib/mcp/consent'
import { OWNER_HOME } from '@/lib/protected-routes'

/**
 * Where an owner lands after signing in. `target` is what login would do anyway.
 *
 * The only `?next=` honoured is the AI connector consent page (validated by `safeConsentReturn`, so
 * never an absolute URL or `//host`). It replaces the dashboard only: an owner who still has to
 * finish onboarding or add a phone keeps that step, because consent needs a gym to exist.
 */
export function ownerPostLoginTarget(target: string, next: string | null | undefined): string {
  if (target !== OWNER_HOME) return target
  return safeConsentReturn(next) ?? target
}
