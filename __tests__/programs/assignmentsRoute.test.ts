/** Assigning a program in a gym with more members than PostgREST returns in one reply. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { fakeRest, uuid } from './fakeRest'

const m = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => m.client }))
vi.mock('@/lib/dal', () => ({
  getAuthUser: async () => ({ user: { id: 'u1' } }),
  getGym: async () => ({ gym: { id: 'g1' } }),
  getGymCore: async () => ({ gym: { id: 'g1' } }),
}))
vi.mock('@/lib/rateLimit', () => ({ checkRateLimit: async () => ({ allowed: true }), ROUTE_LIMITS: { DEFAULT: 1 } }))
vi.mock('@/lib/logger', () => ({ apiLogger: () => ({ error() {} }) }))
vi.mock('@/app/api/_guard', () => ({ passesCsrf: () => true }))
vi.mock('@/lib/activity/record', () => ({ recordOwnerAction: () => {} }))
vi.mock('@/lib/subscriptionGuard', () => ({ assertGymWritable: () => null }))

import { DELETE, GET, POST } from '@/app/api/programs/assignments/route'

const PROGRAM = uuid(999_999)
const FOREIGN = uuid(888_888)
const ids = (n: number) => Array.from({ length: n }, (_, i) => uuid(i))
let db: ReturnType<typeof fakeRest>

const send = (handler: typeof POST, body: unknown) =>
  handler(new NextRequest('http://localhost/api/programs/assignments', { method: 'POST', body: JSON.stringify(body) }))
const list = () => GET(new NextRequest(`http://localhost/api/programs/assignments?programId=${PROGRAM}`))
const upserts = () => db.calls.filter(c => c.verb === 'upsert')

beforeEach(() => {
  db = fakeRest({
    workout_programs: [{ id: PROGRAM, gym_id: 'g1' }],
    members: [...ids(2500).map(id => ({ id, gym_id: 'g1', created_at: '2026-01-01' })), { id: FOREIGN, gym_id: 'g2', created_at: '2026-01-01' }],
    program_assignments: ids(2500).map(id => ({ id, member_id: id, program_id: PROGRAM, gym_id: 'g1', assigned_at: '2026-01-01' })),
  })
  m.client = db.client
})

describe('GET', () => {
  it('lists all 2,500 assigned members', async () => {
    const json = await (await list()).json()
    expect(new Set(json.memberIds).size).toBe(2500)
  })
  it('a failed second page is an error, not a short list', async () => {
    db.fail = c => c.from === 1000
    const res = await list()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Could not load assignments' })
  })
})

describe('POST', () => {
  it('"all" assigns all 2,500 members in batches of 500', async () => {
    const res = await send(POST, { programId: PROGRAM, mode: 'all' })
    expect((await res.json()).assigned).toBe(2500)
    expect(upserts().map(c => c.rows!.length)).toEqual([500, 500, 500, 500, 500])
  })
  it('a failed second page of members assigns nothing', async () => {
    db.fail = c => c.table === 'members' && c.from === 1000
    const res = await send(POST, { programId: PROGRAM, mode: 'all' })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Failed to fetch members' })
    expect(upserts()).toHaveLength(0)
  })
  it('a failed batch of rows is reported and stops', async () => {
    db.fail = c => c.verb === 'upsert' && upserts().length === 2
    const res = await send(POST, { programId: PROGRAM, mode: 'all' })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Could not assign the program' })
    expect(upserts()).toHaveLength(2)
  })
  it('1,500 chosen members are checked 100 at a time and another gym\'s member is left out', async () => {
    const res = await send(POST, { programId: PROGRAM, mode: 'specific', memberIds: [...ids(1499), FOREIGN] })
    expect((await res.json()).assigned).toBe(1499)
    const checks = db.calls.filter(c => c.table === 'members')
    expect(checks).toHaveLength(15)
    expect(Math.max(...checks.map(c => c.inSize!))).toBe(100)
    expect(db.peak).toBe(5)
    expect(upserts().flatMap(c => c.rows!).map(r => r.member_id)).not.toContain(FOREIGN)
  })
  it('a failed check assigns nothing', async () => {
    let n = 0
    db.fail = c => c.table === 'members' && ++n === 7
    const res = await send(POST, { programId: PROGRAM, mode: 'specific', memberIds: ids(1500) })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Failed to verify members' })
    expect(upserts()).toHaveLength(0)
  })
  it('still bounds the request', async () => {
    const res = await send(POST, { programId: PROGRAM, mode: 'specific', memberIds: ids(20_001) })
    expect(res.status).toBe(400)
  })
})

describe('DELETE', () => {
  it('removes 250 members in 3 requests', async () => {
    const res = await send(DELETE, { programId: PROGRAM, memberIds: ids(250) })
    expect((await res.json()).removed).toBe(250)
    expect(db.calls.map(c => c.inSize)).toEqual([100, 100, 50])
    expect(db.tables.program_assignments).toHaveLength(2250)
  })
  it('a failed group is reported', async () => {
    let n = 0
    db.fail = () => ++n === 2
    const res = await send(DELETE, { programId: PROGRAM, memberIds: ids(250) })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Could not unassign members' })
  })
})
