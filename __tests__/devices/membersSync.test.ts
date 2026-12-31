import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createFakeDb } from './fakeDb'

const admin = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin.db }))
vi.mock('@/lib/logger', () => ({
  apiLogger: () => ({ start() {}, end() {}, summary() {}, error() {}, warn() {}, info() {} }),
}))

import { enqueueDeviceCommand, enqueueMembersDeviceSync, syncMembersToDevices } from '@/lib/devices/commands'

type Fake = ReturnType<typeof createFakeDb>
type Action = 'add' | 'remove'
const asDb = (d: Fake) => d as unknown as SupabaseClient

/** The one-member-at-a-time rules the routes looped over before the batch existed: the reference behaviour. */
async function oneByOne(db: Fake, gymId: string, memberId: string, action: Action) {
  const devices = db.tables.attendance_devices.filter(d => d.gym_id === gymId && d.is_active)
  const member = db.tables.members.find(m => m.id === memberId && m.gym_id === gymId)
  if (!member) return 0
  const mapped = db.tables.device_user_map.filter(m => m.gym_id === gymId && m.member_id === memberId).map(m => ({ ...m }))
  const numberPin = member.member_number == null ? null : String(member.member_number)
  let queued = 0
  for (const device of devices) {
    const deviceId = device.id as string
    const myMaps = mapped.filter(m => m.device_id === deviceId)
    const a = { gymId, deviceId, memberId }
    if (action === 'add') {
      if (!numberPin || myMaps.length > 0) continue
      const r = await enqueueDeviceCommand(asDb(db), { ...a, kind: 'add_user', pin: numberPin })
      if (r.queued) queued++
      if (r.queued || r.reason === 'duplicate') {
        await asDb(db).from('device_user_map').upsert(
          [{ gym_id: gymId, device_id: deviceId, pin: numberPin, member_id: memberId }],
          { onConflict: 'device_id,pin', ignoreDuplicates: true },
        )
      }
    } else {
      const pins = new Set(myMaps.map(m => m.pin as string))
      if (numberPin) pins.add(numberPin)
      let allQueued = true
      for (const pin of pins) {
        if (!/^[0-9]{1,9}$/.test(pin)) continue
        const r = await enqueueDeviceCommand(asDb(db), { ...a, kind: 'remove_user', pin })
        if (r.queued) queued++
        else if (r.reason === 'cap') allQueued = false
      }
      if (allQueued && myMaps.length > 0) await asDb(db).from('device_user_map').delete().eq('device_id', deviceId).eq('member_id', memberId)
    }
  }
  return queued
}

// dev1 has room for 3 more commands, so the cap is reached midway; dev2 has plenty.
function mixed() {
  const db = createFakeDb()
  db.tables.attendance_devices.push(
    { id: 'dev1', gym_id: 'gym1', is_active: true }, { id: 'dev2', gym_id: 'gym1', is_active: true },
    { id: 'off', gym_id: 'gym1', is_active: false }, { id: 'devx', gym_id: 'gym2', is_active: true },
  )
  const member = (id: string, member_number: number | null, gym_id = 'gym1') => ({ id, gym_id, member_number })
  db.tables.members.push(
    member('plain', 1), member('mapped', 2), member('nonumber', null), member('pending', 4), member('shares', 9),
    member('foreign', 6, 'gym2'), member('badmap', 7), member('late1', 11), member('late2', 12), member('late3', 13),
  )
  const map = (member_id: string, pin: string, device_id = 'dev1') => ({ gym_id: 'gym1', device_id, member_id, pin })
  // 'mapped' holds pin 9, which is also the number of 'shares'.
  db.tables.device_user_map.push(map('mapped', '9'), map('nonumber', '55'), map('badmap', 'x1'), map('late3', '77'), map('late3', '78', 'dev2'))
  for (const kind of ['add_user', 'remove_user']) db.tables.device_commands.push({ device_id: 'dev1', gym_id: 'gym1', kind, pin: '4', state: 'sent' })
  for (let i = 0; i < 95; i++) db.tables.device_commands.push({ device_id: 'dev1', gym_id: 'gym1', kind: 'add_user', pin: String(1000 + i), state: 'queued' })
  return db
}
const IDS = ['plain', 'mapped', 'nonumber', 'pending', 'shares', 'foreign', 'badmap', 'plain', 'late1', 'late2', 'late3', 'gone']

// Row ids and the interleaving between devices differ; the order within a device is what the cap and the queue see.
const snapshot = (db: Fake) => Object.fromEntries(['device_commands', 'device_user_map'].map(t => [t,
  ['dev1', 'dev2', 'off', 'devx'].map(d => db.tables[t].filter(r => r.device_id === d)
    .map(r => [r.gym_id, r.member_id ?? null, r.kind ?? null, r.pin, r.state ?? null])),
]))

describe('enqueueMembersDeviceSync', () => {
  for (const action of ['add', 'remove'] as const) {
    it(`${action}: same rows as syncing the members one by one`, async () => {
      const before = mixed()
      const after = mixed()
      let queued = 0
      for (const id of IDS) queued += await oneByOne(before, 'gym1', id, action)
      expect(await enqueueMembersDeviceSync(asDb(after), { gymId: 'gym1', memberIds: IDS, action })).toEqual({ queued })
      expect(snapshot(after)).toEqual(snapshot(before))
      expect(after.tables.device_commands.filter(c => c.device_id === 'dev1')).toHaveLength(100)
    })
  }

  function big(devices: number) {
    const db = createFakeDb()
    for (let i = 0; i < devices; i++) db.tables.attendance_devices.push({ id: `dev${i}`, gym_id: 'gym1', is_active: true })
    for (let i = 0; i < 200; i++) db.tables.members.push({ id: `m${i}`, gym_id: 'gym1', member_number: i + 1 })
    for (let i = 0; i < 200; i++) db.tables.device_user_map.push({ gym_id: 'gym1', device_id: 'other', member_id: `m${i}`, pin: String(5000 + i) })
    const count = { n: 0, longestIn: 0 }
    const from = db.from
    db.from = (table: string) => {
      count.n++
      const b = from(table) as Record<string, (...args: unknown[]) => unknown>
      const inFilter = b.in
      b.in = (c, v) => { count.longestIn = Math.max(count.longestIn, (v as unknown[]).length); return inFilter(c, v) }
      return b
    }
    return { db, count, ids: Array.from({ length: 200 }, (_, i) => `m${i}`) }
  }

  it('costs one query for a gym without a device', async () => {
    const { db, count, ids } = big(0)
    await enqueueMembersDeviceSync(asDb(db), { gymId: 'gym1', memberIds: ids, action: 'add' })
    expect(count.n).toBe(1)
  })

  for (const action of ['add', 'remove'] as const) {
    it(`${action}: stays under 15 queries for 200 members on one device, with short id lists`, async () => {
      const { db, count, ids } = big(1)
      expect(await enqueueMembersDeviceSync(asDb(db), { gymId: 'gym1', memberIds: ids, action })).toEqual({ queued: 100 })
      expect(count.n).toBeLessThan(15)
      expect(count.longestIn).toBeLessThanOrEqual(100)
    })
  }

  it('makes no query for no members', async () => {
    const { db, count } = big(1)
    await enqueueMembersDeviceSync(asDb(db), { gymId: 'gym1', memberIds: [], action: 'add' })
    expect(count.n).toBe(0)
  })

  it('carries on with the other devices when one fails', async () => {
    const db = mixed()
    let inserts = 0
    db.failOn = (t, op) => t === 'device_commands' && op === 'insert' && inserts++ === 0
    await enqueueMembersDeviceSync(asDb(db), { gymId: 'gym1', memberIds: ['plain'], action: 'add' })
    expect(db.tables.device_commands.filter(c => c.device_id === 'dev2')).toHaveLength(1)
    // Nothing was queued on the failed device, so its pin must not be pre-mapped either.
    expect(db.tables.device_user_map.filter(m => m.member_id === 'plain').map(m => m.device_id)).toEqual(['dev2'])
  })

  it('never throws', async () => {
    for (const table of ['attendance_devices', 'members', 'device_user_map', 'device_commands']) {
      const db = mixed()
      db.failOn = t => t === table
      admin.db = db
      await expect(syncMembersToDevices('gym1', IDS, 'remove')).resolves.toBeUndefined()
    }
    admin.db = null
    await expect(syncMembersToDevices('gym1', IDS, 'add')).resolves.toBeUndefined()
  })
})
