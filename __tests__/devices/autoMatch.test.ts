import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createFakeDb } from './fakeDb'

const holder = vi.hoisted(() => ({ db: null as unknown }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/logger', () => ({
  apiLogger: () => ({ start() {}, end() {}, summary() {}, error() {}, warn() {}, info() {} }),
}))
vi.mock('@/lib/push/leaderboardEvents', () => ({ scheduleLeaderboardPush: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => holder.db }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => holder.db }))
vi.mock('@/lib/dal', () => ({
  getAuthUser: async () => ({ user: { id: 'u' } }),
  getGymCore: async () => ({ gym: { id: 'gym1', plan_type: 'pro' } }),
}))
vi.mock('@/lib/subscription-utils', () => ({
  gymIsWritable: () => true, gymMayUseBiometric: () => true, biometricDeviceLimit: () => 5, BIOMETRIC_NOT_INCLUDED_MESSAGE: '',
}))
vi.mock('@/lib/subscriptionGuard', () => ({ SUBSCRIPTION_ENDED_MESSAGE: '' }))
vi.mock('@/lib/devices/commands', () => ({ enqueueDeviceCommand: async () => ({}) }))

import { autoMatchByMemberNumber } from '@/app/owner/biometric/actions'
import { replayUnmappedPunches } from '@/lib/devices/processPunch'

const NOW = new Date('2026-11-09T12:00:00Z')
const DEVICE = '00000000-0000-4000-8000-000000000001'
// Out of order on purpose: in, out, then a third punch that must be a duplicate.
const TIMES = ['2026-11-09T04:00:00.000Z', '2026-11-09T03:30:00.000Z', '2026-11-09T04:30:00.000Z']

type Fake = ReturnType<typeof createFakeDb>

function seed(members: number, perMember: number) {
  const db = createFakeDb()
  const count = { requests: 0 }
  const from = db.from
  db.from = (table: string) => { count.requests++; return from(table) }
  db.tables.attendance_devices.push({ id: DEVICE, gym_id: 'gym1', timezone: 'Asia/Kolkata' })
  for (let n = 1; n <= members; n++) {
    db.tables.members.push({ id: `mem${n}`, gym_id: 'gym1', member_number: n })
    for (let t = 0; t < perMember; t++) {
      db.tables.device_punches.push({ id: `p${String(n).padStart(4, '0')}-${t}`, gym_id: 'gym1', device_id: DEVICE, pin: String(n), punched_at: TIMES[t], state: 'unmapped', member_id: null })
    }
  }
  holder.db = db
  return { db, count }
}

const snapshot = (db: Fake) => ({
  maps: db.tables.device_user_map.map(r => `${r.pin}>${r.member_id}`).sort(),
  attendance: db.tables.attendance.map(r => `${r.member_id} ${r.date} ${r.session} ${r.created_at} ${r.check_out_time} ${r.source}`).sort(),
  punches: db.tables.device_punches.map(r => `${r.id} ${r.state} ${r.member_id}`).sort(),
})

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW) })
afterEach(() => vi.useRealTimers())

describe('autoMatchByMemberNumber', () => {
  it('gives the same result as one member at a time, with far fewer requests', async () => {
    const old = seed(100, 3)
    for (let n = 1; n <= 100; n++) {
      await (old.db as unknown as SupabaseClient).from('device_user_map').insert({ gym_id: 'gym1', device_id: DEVICE, pin: String(n), member_id: `mem${n}` })
      await replayUnmappedPunches(old.db as unknown as SupabaseClient, { gymId: 'gym1', deviceId: DEVICE, pin: String(n), memberId: `mem${n}` })
    }
    const next = seed(100, 3)
    expect(await autoMatchByMemberNumber(DEVICE)).toEqual({ ok: true, data: { matched: 100 } })
    expect(snapshot(next.db)).toEqual(snapshot(old.db))
    // Per member: no insert, device lookup or punch lookup of its own any more.
    expect(next.count.requests).toBeLessThan(old.count.requests - 270)
  })

  it('reads past the 1000-row cap', async () => {
    const { db } = seed(600, 3)
    db.maxRows = 1000
    expect(await autoMatchByMemberNumber(DEVICE)).toEqual({ ok: true, data: { matched: 600 } })
    expect(db.tables.device_punches.filter(r => r.state === 'unmapped')).toHaveLength(0)
  })

  it('counts and replays only the rows the upsert inserted', async () => {
    const { db } = seed(3, 2)
    const from = db.from
    // Pin 2 is linked by someone else after the "already linked" list was read.
    db.from = (table: string) => {
      const q = from(table) as Record<string, (...a: unknown[]) => unknown>
      if (table === 'device_user_map') {
        const upsert = q.upsert
        q.upsert = (...a: unknown[]) => {
          db.tables.device_user_map.push({ id: 'x', gym_id: 'gym1', device_id: DEVICE, pin: '2', member_id: 'other' })
          return upsert(...a)
        }
      }
      return q as ReturnType<typeof from>
    }
    expect(await autoMatchByMemberNumber(DEVICE)).toEqual({ ok: true, data: { matched: 2 } })
    expect(db.tables.device_punches.filter(r => r.pin === '2').map(r => r.state)).toEqual(['unmapped', 'unmapped'])
  })

  it('falls back to one insert per member when the upsert is refused', async () => {
    const { db } = seed(4, 1)
    db.failOn = (table, op) => table === 'device_user_map' && op === 'upsert'
    expect(await autoMatchByMemberNumber(DEVICE)).toEqual({ ok: true, data: { matched: 4 } })
    expect(db.tables.attendance).toHaveLength(4)
  })

  it('finishes the other members when one fails, then throws', async () => {
    const { db } = seed(12, 2)
    const from = db.from
    db.from = (table: string) => {
      const q = from(table) as Record<string, (...a: unknown[]) => unknown>
      if (table === 'attendance') {
        const insert = q.insert
        q.insert = (...a: unknown[]) => {
          if ((a[0] as { member_id: string }).member_id === 'mem2') throw new Error('boom')
          return insert(...a)
        }
      }
      return q as ReturnType<typeof from>
    }
    await expect(autoMatchByMemberNumber(DEVICE)).rejects.toThrow('boom')
    expect(db.tables.attendance).toHaveLength(11)
    expect(db.tables.device_punches.filter(r => r.state === 'applied')).toHaveLength(22)
  })
})
