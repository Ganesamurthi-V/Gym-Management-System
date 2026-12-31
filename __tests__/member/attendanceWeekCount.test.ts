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

/** "This week" on /m/attendance must be the number Home shows: attended days from Sunday to today. */
describe('getMemberAttendance thisWeekCount', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers(); rows.length = 0 })

  it('starts again on Sunday', async () => {
    vi.setSystemTime(new Date('2026-12-27T14:00:00+05:30')) // Sunday
    rows.push(visit('2026-12-26'), visit('2026-12-25'), visit('2026-12-24'), visit('2026-12-27'))
    expect((await getMemberAttendance()).thisWeekCount).toBe(1)
  })

  it('counts from Sunday midweek, and two sessions on one day once', async () => {
    vi.setSystemTime(new Date('2026-12-23T14:00:00+05:30')) // Wednesday
    rows.push(visit('2026-12-23', 'evening'), visit('2026-12-23'), visit('2026-12-20'), visit('2026-12-19'))
    expect((await getMemberAttendance()).thisWeekCount).toBe(2)
  })
})
