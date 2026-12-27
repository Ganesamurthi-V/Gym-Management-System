/** Visit counts for the Progress header. Pure; both inputs are IST calendar dates (YYYY-MM-DD). */
import { dayNumber } from '@/lib/progress/chart'

export interface VisitSummary {
  /** Distinct days with a check-in in the 30 days ending today. */
  last30: number
  /** Days visited per rolling 7-day week, oldest first; the last one ends today. */
  weeks: number[]
}

export function visitSummary(dates: Iterable<string>, today: string, weekCount = 8): VisitSummary {
  const weeks = new Array<number>(weekCount).fill(0)
  let last30 = 0
  for (const date of new Set(dates)) {
    const ago = dayNumber(today) - dayNumber(date)
    if (ago < 0) continue
    if (ago < 30) last30++
    const week = Math.floor(ago / 7)
    if (week < weekCount) weeks[weekCount - 1 - week]++
  }
  return { last30, weeks }
}
