import type { ProbeResult } from './probe'

// On 18 Dec 2026 (21:40 UTC) Supabase stalled for 15-20 s and one cause raised 7 alerts: api-health-deep plus six
// per-check watchdog alerts. The deep and watchdog bodies are now read here and folded into ONE `supabase` result.
// Both bodies are untrusted: parse defensively, copy only short names/codes.

const DEEP = 'api-health-deep'
const WATCHDOG = 'api-watchdog'
const DEEP_CHECKS: Record<string, string> = { supabase_db: 'database', supabase_auth: 'login (auth)' }
const MAX_TEXT = 40
const MAX_REASON = 200

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

function parse(body: string | undefined): Json | null {
  if (body === undefined) return null
  try {
    const v: unknown = JSON.parse(body)
    return isObj(v) ? v : null
  } catch {
    return null
  }
}

/** Short, single-line, safe-to-print code. Anything else becomes ''. */
function short(v: unknown): string {
  if (typeof v !== 'string') return ''
  return v.replace(/[^\w .:/-]/g, '').trim().slice(0, MAX_TEXT)
}

/** Reasons for the Supabase checks that are not ok in a deep body; [] when none (or body unusable). */
export function deepSupabaseFailures(body: string | undefined): string[] | null {
  const j = parse(body)
  if (!j) return null
  const checks = isObj(j.checks) ? j.checks : {}
  const out: string[] = []
  for (const [key, label] of Object.entries(DEEP_CHECKS)) {
    const c = checks[key]
    if (isObj(c) && c.ok === false) out.push(`${label}: ${short(c.detail) || 'failed'}`)
  }
  return out
}

/** Watchdog reason when it reports the database as unresponsive, '' when not, null when the body is unusable. */
export function watchdogSupabaseFailure(body: string | undefined): string | null {
  const j = parse(body)
  if (!j) return null
  const db = j.database
  if (!isObj(db) || db.unresponsive !== true) return ''
  const n = Array.isArray(db.blind) ? db.blind.length : 0
  const err = short(db.error)
  const what = n > 0 ? `${n} watchdog checks got no answer` : 'the watchdog got no answer from the database'
  return err ? `${what} (${err})` : what
}

/**
 * Adds the synthetic `supabase` result and, when Supabase is the whole cause of a deep 503, turns `api-health-deep`
 * ok for this run. Pure; other results pass through unchanged. `supabase` is omitted when neither body was readable,
 * so its alert state is left untouched.
 */
export function applySupabase(results: ProbeResult[]): ProbeResult[] {
  const deep = results.find((r) => r.name === DEEP)
  const dog = results.find((r) => r.name === WATCHDOG)
  const deepFails = deep ? deepSupabaseFailures(deep.body) : null
  const dogFail = dog ? watchdogSupabaseFailure(dog.body) : null
  if (deepFails === null && dogFail === null) return results

  const parts: string[] = []
  if (deepFails && deepFails.length > 0) parts.push(deepFails.join(', '))
  if (dogFail) parts.push(dogFail)
  const down = parts.length > 0
  const supabase: ProbeResult = down
    ? { name: 'supabase', critical: true, ok: false, reason: parts.join('; ').slice(0, MAX_REASON), kind: 'supabase' }
    : { name: 'supabase', critical: true, ok: true, reason: '' }

  const wholeCause = deep !== undefined && !deep.ok && deep.status === 503 && deepFails !== null && deepFails.length > 0
  const out = results.map((r) => (wholeCause && r.name === DEEP ? { name: r.name, critical: r.critical, ok: true, reason: '' } : r))
  out.push(supabase)
  return out
}
