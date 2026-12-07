import { z } from 'zod'
import type { McpContext, McpToolResult } from '@/lib/mcp/types'
import { istToday } from '@/lib/gamification/periods'

export const READ_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const

/** Never surface PostgREST/SQL error text to the model; the detail goes to the server log. */
export function queryFailed(ctx: McpContext, what: string, error: unknown): McpToolResult {
  ctx.log.error(`mcp ${what} query failed`, error)
  return { ok: false, code: 'QUERY_FAILED', message: `Could not load ${what} from GymFlow. Please try again in a minute.` }
}

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(s => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s, 'Not a real date')

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

export { istToday }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type MemberRef = { kind: 'uuid'; id: string } | { kind: 'number'; n: number } | null

/** "GF0012", "gf12", "12" or a member uuid. Returns null for anything else. */
export function parseMemberRef(raw: string): MemberRef {
  const s = raw.trim()
  if (UUID_RE.test(s)) return { kind: 'uuid', id: s.toLowerCase() }
  const m = /^(?:GF)?(\d{1,9})$/i.exec(s)
  return m ? { kind: 'number', n: Number(m[1]) } : null
}

/** Escape for a PostgREST ilike value: LIKE wildcards, backslash and the `*` alias are literal text. */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_*]/g, c => '\\' + c)
}

/** Embed of a member's plans, newest end date first; callers take the first row. */
export const MEMBER_SELECT =
  'id, member_number, name, pending_amount, created_at, memberships:memberships!fk_memberships_member_same_gym(plan, category, start_date, end_date, amount)'
