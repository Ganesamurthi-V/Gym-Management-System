import { describe, expect, it } from 'vitest'
import { formatDate, formatIST } from '@/lib/utils'
import { formatDate as memberDate } from '@/lib/member/member-utils'

describe('Indian dates on any machine', () => {
  // 20:00 UTC is already 01:30 the next day in India.
  it('shows a timestamp as its Indian day and time', () => {
    expect(formatDate('2026-12-23T20:00:00+00:00')).toBe('24 Dec 2026')
    expect(memberDate('2026-12-23T20:00:00+00:00')).toBe('24 Dec 2026')
    expect(formatIST('2026-12-23T20:00:00.123456+00:00', 'dd MMM yyyy, h:mm a')).toBe('24 Dec 2026, 1:30 AM')
    expect(formatIST(new Date('2026-12-23T20:00:00Z'), 'EEE')).toBe('Thu')
  })
  it('leaves a plain day alone', () => {
    expect(formatDate('2026-12-23')).toBe('23 Dec 2026')
    expect(memberDate('2026-12-23')).toBe('23 Dec 2026')
  })
})
