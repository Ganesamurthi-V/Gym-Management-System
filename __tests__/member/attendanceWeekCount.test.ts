import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const rows: Array<{ date: string; session: string; created_at: string }> = []
const query = {
  select: () => query,
  gte: () => query,
  order: () => query,
  limit: async () => ({ data: rows, error: null }),
}
vi.mock('server-only', () => ({}))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), cache: <T,>(fn: T) => fn }))
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({ from: () => query }) }))

import { getMemberAttendance } from '@/lib/member/member-data'

const visit = (date: string, session = 'morning') => ({ date, session, created_at: `${date}T07:00:00+05:30` })

/** "This week" on /m/attendance must be the number Home shows: attended days in the last 7, today included. */
describe('getMemberAttendance thisWeekCount', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers(); rows.length = 0 })

  it('still counts Thursday to Saturday on a Sunday', async () => {
    vi.setSystemTime(new Date('2026-12-27T14:00:00+05:30')) // Sunday
    rows.push(visit('2026-12-26'), visit('2026-12-25'), visit('2026-12-24'), visit('2026-12-20'))
    expect((await getMemberAttendance()).thisWeekCount).toBe(3)
  })

  it('counts the last seven days midweek, and two sessions on one day once', async () => {
    vi.setSystemTime(new Date('2026-12-23T14:00:00+05:30')) // Wednesday
    rows.push(visit('2026-12-23', 'evening'), visit('2026-12-23'), visit('2026-12-17'), visit('2026-12-16'))
    expect((await getMemberAttendance()).thisWeekCount).toBe(2)
  })
})
