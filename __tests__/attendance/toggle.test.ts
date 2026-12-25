import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { toggleAttendance } from '@/lib/attendance/toggle'

const IN = '2026-12-24T04:00:00.000Z'
const MIN = 60_000

function setup(row: { id: string; created_at: string; check_out_time: string | null }) {
  const update = vi.fn(() => ({ eq: async () => ({ error: null }) }))
  const query: Record<string, unknown> = { maybeSingle: async () => ({ data: row, error: null }), update }
  query.select = () => query
  query.eq = () => query
  const run = (afterMs: number, minStayMs?: number) =>
    toggleAttendance({ from: () => query } as unknown as SupabaseClient, {
      gymId: 'g', memberId: 'm', date: '2026-12-24', session: 'morning', at: new Date(Date.parse(IN) + afterMs), minStayMs,
    })
  return { run, update }
}
const inside = { id: 'a', created_at: IN, check_out_time: null }

describe('toggleAttendance minStayMs', () => {
  it('changes nothing when the entry repeats within the minimum stay', async () => {
    const { run, update } = setup(inside)
    expect(await run(2 * MIN - 1, 2 * MIN)).toMatchObject({ ok: true, action: 'already_in', checkInTime: IN, checkOutTime: null })
    expect(update).not.toHaveBeenCalled()
  })

  it('checks out from exactly the minimum stay', async () => {
    const { run, update } = setup(inside)
    expect(await run(2 * MIN, 2 * MIN)).toMatchObject({ action: 'check_out' })
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('lets a member out whose device check-in is dated well ahead', async () => {
    expect(await setup(inside).run(-60 * MIN, 2 * MIN)).toMatchObject({ action: 'check_out' })
  })

  it('leaves devices and the assistant, which pass no minimum, as they were', async () => {
    expect(await setup(inside).run(1_000)).toMatchObject({ action: 'check_out' })
  })

  it('still reports a member who has already left', async () => {
    const left = { ...inside, check_out_time: '2026-12-24T04:01:00.000Z' }
    expect(await setup(left).run(MIN, 2 * MIN)).toMatchObject({ action: 'already_out' })
  })

  it('two kiosks at the same instant: the slower one hears "already in", not an error', async () => {
    const answers = [null, inside]
    const query: Record<string, unknown> = {
      maybeSingle: async () => ({ data: answers.shift(), error: null }),
      insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: '23505', message: 'duplicate key' } }) }) }),
    }
    query.select = () => query
    query.eq = () => query
    expect(await toggleAttendance({ from: () => query } as unknown as SupabaseClient, {
      gymId: 'g', memberId: 'm', date: '2026-12-24', session: 'morning', at: new Date(IN), minStayMs: 2 * MIN,
    })).toMatchObject({ ok: true, action: 'already_in', attendanceId: 'a' })
  })
})
