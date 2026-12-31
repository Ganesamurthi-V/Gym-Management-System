import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { todayIST } from '@/lib/utils'

const h = vi.hoisted(() => ({
  db: null as unknown,
  after: [] as Array<() => unknown>,
  deleteCache: vi.fn(async (_key: string) => {}),
  schedule: vi.fn(),
  alert: vi.fn(),
}))
vi.mock('server-only', () => ({}))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (fn: () => unknown) => { h.after.push(fn) },
}))
vi.mock('@/lib/api/withAuth', () => ({
  withAuth: (_name: string, handler: (req: NextRequest, ctx: unknown) => unknown) => (req: NextRequest) =>
    handler(req, { supabase: h.db, gym: { id: 'gym-1' }, log: { error() {} } }),
}))
vi.mock('@/lib/cache', () => ({ deleteCache: h.deleteCache }))
vi.mock('@/lib/push/leaderboardEvents', () => ({ scheduleLeaderboardPush: h.schedule }))
vi.mock('@/lib/monitoring/alert', () => ({ reportAlertInBackground: h.alert }))

import { POST } from '@/app/api/attendance/check/route'

type Att = { id: string; created_at: string; check_out_time: string | null }
type Reply = { data: unknown; error: { code?: string; message: string } | null }

/** One entry in `requests` per round trip. */
function fakeDb(memberReply: Reply, insertReply: Reply = { data: { id: 'att-new' }, error: null }) {
  const requests: Array<{ table: string; op: string; columns: string; filters: Record<string, unknown> }> = []
  const from = (table: string) => {
    const req = { table, op: 'select', columns: '', filters: {} as Record<string, unknown> }
    const run = (): Reply => {
      requests.push(req)
      if (req.op === 'insert') return insertReply
      if (req.op === 'update') return { data: null, error: null }
      return table === 'members' ? memberReply : { data: null, error: null }
    }
    const q: Record<string, unknown> = {
      select: (c: string) => { if (req.op === 'select') req.columns = c; return q },
      insert: () => { req.op = 'insert'; return q },
      update: () => { req.op = 'update'; return q },
      eq: (c: string, v: unknown) => { req.filters[c] = v; return q },
      order: () => q,
      limit: () => q,
      single: async () => run(),
      maybeSingle: async () => run(),
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no),
    }
    return q
  }
  h.db = { from }
  return requests
}

const found = (attendance: Att[]): Reply => ({
  data: { id: 'mem-1', name: 'Asha', member_number: 7, memberships: [{ end_date: '2027-01-31' }], attendance },
  error: null,
})
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

async function check(body: Record<string, unknown> = {}) {
  const res = await POST(new NextRequest('http://localhost/api/attendance/check', {
    method: 'POST', body: JSON.stringify({ member_number: 7, session: 'morning', date: todayIST(), ...body }),
  }))
  return { status: res.status, json: await res.json() }
}

beforeEach(() => { vi.clearAllMocks(); h.after.length = 0 })

describe('POST /api/attendance/check', () => {
  it('check-in is one read and one write, scoped to the gym, date and session', async () => {
    const requests = fakeDb(found([]))
    const r = await check()
    expect(r.json.data).toMatchObject({ action: 'check_in', attendance_id: 'att-new', expiry_date: '2027-01-31', member: { id: 'mem-1' } })
    expect(requests.map(x => `${x.table}:${x.op}`)).toEqual(['members:select', 'attendance:insert'])
    expect(requests[0].columns).toContain('attendance!fk_attendance_member_same_gym(id, created_at, check_out_time)')
    expect(requests[0].columns).not.toContain('!inner')
    expect(requests[0].filters).toEqual({ gym_id: 'gym-1', member_number: 7, 'attendance.date': todayIST(), 'attendance.session': 'morning' })
  })

  it('clears the dashboard cache after the response, not before it', async () => {
    fakeDb(found([]))
    await check()
    expect(h.deleteCache).not.toHaveBeenCalled()
    await Promise.all(h.after.map(fn => fn()))
    expect(h.deleteCache).toHaveBeenCalledWith(`gym:gym-1:dashboard:${todayIST()}`)
    expect(h.schedule).toHaveBeenCalledWith({ gymId: 'gym-1', memberId: 'mem-1', attendanceId: 'att-new', date: todayIST() })
  })

  it('check-out is one read and one write', async () => {
    const requests = fakeDb(found([{ id: 'a', created_at: ago(60 * 60_000), check_out_time: null }]))
    const r = await check()
    expect(r.json.data).toMatchObject({ action: 'check_out', attendance_id: 'a', duration_minutes: 60 })
    expect(requests.map(x => `${x.table}:${x.op}`)).toEqual(['members:select', 'attendance:update'])
    expect(h.after).toHaveLength(0)
  })

  it('says already in within 2 minutes, without writing', async () => {
    const requests = fakeDb(found([{ id: 'a', created_at: ago(30_000), check_out_time: null }]))
    expect((await check()).json.data).toMatchObject({ action: 'already_in', attendance_id: 'a' })
    expect(requests).toHaveLength(1)
  })

  it('says already out for a member who has left', async () => {
    const out = ago(60_000)
    const requests = fakeDb(found([{ id: 'a', created_at: ago(60 * 60_000), check_out_time: out }]))
    expect((await check()).json.data).toMatchObject({ action: 'already_out', check_out_time: out })
    expect(requests).toHaveLength(1)
  })

  it('answers 404 for an unknown member number', async () => {
    fakeDb({ data: null, error: { code: 'PGRST116', message: 'no rows' } })
    const r = await check()
    expect(r.status).toBe(404)
    expect(r.json.error).toEqual({ code: 'NOT_FOUND', message: 'Member ID not found' })
  })

  it.each(['22003', '22P02'])('answers 404 for a number that cannot be an ID, such as a phone number (%s)', async code => {
    fakeDb({ data: null, error: { code, message: 'out of range' } })
    expect((await check({ member_number: 9876543210 })).status).toBe(404)
  })

  it('answers 500 when the lookup fails for another reason', async () => {
    const requests = fakeDb({ data: null, error: { code: '57014', message: 'timeout' } })
    const r = await check()
    expect(r.status).toBe(500)
    expect(r.json.error).toEqual({ code: 'DATABASE_ERROR', message: 'timeout' })
    expect(requests).toHaveLength(1)
  })

  it('answers 500 and alerts when the insert fails', async () => {
    fakeDb(found([]), { data: null, error: { code: 'XX000', message: 'no insert' } })
    expect((await check()).status).toBe(500)
    expect(h.alert).toHaveBeenCalledTimes(1)
  })
})
