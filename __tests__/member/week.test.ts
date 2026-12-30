import { describe, expect, it } from 'vitest'
import { daysThisWeek, weekDates } from '@/lib/member/week'

// Wednesday 30 Dec 2026; its week is Sunday 27 Dec to Saturday 2 Jan.
const today = '2026-12-30'

describe('member week (Sunday to Saturday)', () => {
  it('starts on Sunday and crosses the year', () => {
    expect(weekDates(today)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
    expect(weekDates('2026-12-27')[0]).toBe('2026-12-27')
    expect(weekDates('2027-01-02')[0]).toBe('2026-12-27')
  })
  it('counts only days of this week', () => {
    expect(daysThisWeek(new Set(['2026-12-26', '2026-12-27', '2026-12-30']), today)).toBe(2)
  })
})
