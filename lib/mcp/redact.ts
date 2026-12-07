import { formatMemberId } from '@/types'
import { formatCurrency } from '@/lib/utils'

/**
 * The only place member rows are shaped for the AI connector. Output is built field by field
 * (allowlist), never by spreading a row, so a column added to `members` later cannot leak.
 * Never emitted: phone, email, address/area, auth_user_id, photo, medical/emergency details, notes.
 */

export type RawMembershipRow = {
  plan?: string | null
  category?: string | null
  start_date?: string | null
  end_date?: string | null
  amount?: number | null
}

export type RawMemberRow = {
  id?: string
  member_number?: number | null
  name?: string | null
  pending_amount?: number | null
  created_at?: string | null
  memberships?: RawMembershipRow[] | null
}

export type MemberStatus = 'active' | 'expiring' | 'expired'

/** Same thresholds as `getMemberStatus` in lib/utils.ts and get_gym_dashboard (<= 7 days = expiring). */
export function statusFor(endDate: string | null | undefined, today: string): MemberStatus {
  if (!endDate || endDate < today) return 'expired'
  const days = daysBetween(today, endDate)
  return days <= 7 ? 'expiring' : 'active'
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export function money(amount: number | null | undefined) {
  const n = Number(amount ?? 0)
  return { amount: n, formatted: formatCurrency(n) }
}

/**
 * Latest plan of a member, by end_date. Do not trust the embed order: PostgREST ignores it when the
 * query embeds memberships twice (list_expiring_memberships), and all rows arrive oldest first.
 */
export function latestMembership(row: RawMemberRow): RawMembershipRow | null {
  return (row.memberships ?? []).reduce<RawMembershipRow | null>(
    (best, m) => (!best || (m.end_date ?? '') > (best.end_date ?? '') ? m : best), null)
}

export function redactMember(row: RawMemberRow, today: string) {
  const ms = latestMembership(row)
  const endDate = ms?.end_date ?? null
  return {
    member_id: formatMemberId(row.member_number ?? null),
    name: row.name ?? '',
    status: statusFor(endDate, today),
    plan: ms?.plan ?? null,
    start_date: ms?.start_date ?? null,
    end_date: endDate,
    days_remaining: endDate ? daysBetween(today, endDate) : null,
    pending_dues: money(row.pending_amount),
  }
}
