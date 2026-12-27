import { describe, it, expect } from 'vitest'
import {
  scaleX, scaleY, shortDate, longDate, istDateOf, formatDuration, fmtNum, dayNumber,
} from '@/lib/progress/chart'

describe('scales', () => {
  it('maps value to y, higher is smaller y', () => {
    expect(scaleY(10, 0, 10, 0, 100)).toBe(0)
    expect(scaleY(0, 0, 10, 0, 100)).toBe(100)
    expect(scaleY(5, 5, 5, 0, 100)).toBe(50)
  })
  it('maps date to x and centres a single point', () => {
    expect(scaleX('2026-09-01', '2026-09-01', '2026-09-11', 0, 100)).toBe(0)
    expect(scaleX('2026-09-06', '2026-09-01', '2026-09-11', 0, 100)).toBe(50)
    expect(scaleX('2026-09-01', '2026-09-01', '2026-09-01', 0, 100)).toBe(50)
  })
  it('counts days across month ends', () => {
    expect(dayNumber('2026-03-01') - dayNumber('2026-02-28')).toBe(1)
  })
})

describe('formatting', () => {
  it('formats dates without timezone shifts', () => {
    expect(shortDate('2026-09-03')).toBe('3 Sep')
    expect(longDate('2026-09-03')).toBe('Thu, 3 Sep 2026')
  })
  it('converts a UTC timestamp to the IST day', () => {
    expect(istDateOf('2026-09-03T19:00:00Z')).toBe('2026-09-04')
    expect(istDateOf('2026-09-03T10:00:00Z')).toBe('2026-09-03')
  })
  it('formats duration and numbers', () => {
    expect(formatDuration(2520)).toBe('42 min')
    expect(formatDuration(20)).toBe('<1 min')
    expect(fmtNum(72)).toBe('72')
    expect(fmtNum(72.46)).toBe('72.5')
  })
})
