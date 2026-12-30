import { addDays, dayOfWeek } from '@/lib/gamification/periods'

/**
 * The member's own week on Home and Attendance: Sunday to Saturday, India days. Pure.
 * Only what a member sees about themselves uses this; boards, XP and WhatsApp keep their own rules in SQL.
 */

/** The seven dates of the week `today` is in, Sunday first. */
export function weekDates(today: string): string[] {
  const sunday = addDays(today, -dayOfWeek(today))
  return Array.from({ length: 7 }, (_, i) => addDays(sunday, i))
}

export function daysThisWeek(attended: ReadonlySet<string>, today: string): number {
  return weekDates(today).filter((d) => attended.has(d)).length
}
