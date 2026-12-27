import { describe, expect, it } from 'vitest'
import { istToday } from '@/lib/gamification/periods'
import { visitSummary } from '@/lib/progress/visits'

describe('visitSummary', () => {
  it('is all zeros with no visits', () => {
    expect(visitSummary([], '2026-12-26')).toEqual({ last30: 0, weeks: [0, 0, 0, 0, 0, 0, 0, 0] })
  })

  it('uses rolling 7-day weeks ending today and counts a day once', () => {
    const dates = ['2026-12-26', '2026-12-26', '2026-12-20', '2026-12-19', '2026-11-01', '2026-10-31']
    // 20 Dec is 6 days ago (this week), 19 Dec is 7 (last week), 1 Nov is 55 (oldest week), 31 Oct is out.
    expect(visitSummary(dates, '2026-12-26').weeks).toEqual([1, 0, 0, 0, 0, 0, 1, 2])
  })

  it('counts 30 days including today', () => {
    expect(visitSummary(['2026-11-27', '2026-11-26'], '2026-12-26').last30).toBe(1)
  })

  it('follows the IST day, not the UTC day', () => {
    // 00:30 IST on 26 Dec is still 25 Dec in UTC.
    const today = istToday(new Date('2026-12-25T19:00:00Z'))
    expect(visitSummary(['2026-12-26'], today)).toMatchObject({ last30: 1, weeks: [0, 0, 0, 0, 0, 0, 0, 1] })
  })
})
