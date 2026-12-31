import { addDaysIso } from '@/lib/progress/plan'

/**
 * From when the payments page loads rows: the earlier of this month's and this week's (Monday) start, as India days,
 * less one day so that "Today", "This week" and "This month" on the phone's own clock can never reach further back.
 */
export function paymentsWindowStart(today: string): string {
  const monthStart = `${today.slice(0, 8)}01`
  const weekStart = addDaysIso(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
  const first = weekStart < monthStart ? weekStart : monthStart
  return new Date(`${addDaysIso(first, -1)}T00:00:00+05:30`).toISOString()
}

/** A membership is a renewal when the same member has an earlier one, in these rows or (hasEarlier) outside them. */
export function markRenewals<T extends { member_id: string; created_at: string }>(rows: T[], hasEarlier = new Set<string>()) {
  const firstSeen = new Map<string, string>()
  for (const r of rows) {
    const seen = firstSeen.get(r.member_id)
    if (seen === undefined || r.created_at < seen) firstSeen.set(r.member_id, r.created_at)
  }
  return rows.map(r => ({ ...r, is_renewal: hasEarlier.has(r.member_id) || firstSeen.get(r.member_id) !== r.created_at }))
}

/** A row added while pages are read can push another onto the next page too, which would count its money twice. */
export function uniqueById<T extends { id: string }>(rows: T[]): T[] {
  return Array.from(new Map(rows.map(r => [r.id, r])).values())
}
