/** The biometric page in a gym with more members and links than PostgREST returns in one reply. */
import { beforeEach, describe, expect, it } from 'vitest'
import * as fetchAll from '@/lib/supabase/fetch-all'
import * as ui from '@/lib/devices/ui'
import { loadPage } from '../owner/loadPage'
import { fakeRest, uuid } from '../programs/fakeRest'

let db: ReturnType<typeof fakeRest>

const Page = loadPage<() => Promise<{ props: Record<string, Array<Record<string, unknown>>> }>>('app/owner/biometric/page.tsx', {
  '@/lib/supabase/server': { createClient: async () => db.client },
  '@/lib/supabase/fetch-all': fetchAll,
  '@/lib/owner/access': { requireOwnerAccess: async () => ({ gym: { id: 'g' } }) },
  '@/lib/devices/ui': ui,
  './BiometricClient': { BiometricClient: 'BiometricClient' },
})

const many = <T>(build: (i: number) => T) => Array.from({ length: 2500 }, (_, i) => build(i))
const at = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString()
const pad = (i: number) => String(i).padStart(4, '0')

beforeEach(() => {
  db = fakeRest({
    // Joined in the reverse of name order, so the display order cannot come from the paging order.
    members: many(i => ({ id: uuid(i), gym_id: 'g', name: `Member ${pad(2499 - i)}`, member_number: i, created_at: at(i) })),
    device_user_map: many(i => ({
      id: uuid(i), gym_id: 'g', device_id: 'd', pin: String(i), blocked: false, created_at: at(i),
      member: { name: `Member ${pad(i)}`, member_number: i },
    })),
    device_punches: [{ id: 'p', gym_id: 'g', device_id: 'd', pin: '2400', punched_at: at(0), created_at: at(0), state: 'counted' }],
    attendance_devices: [{ id: 'd', gym_id: 'g', name: 'Door', serial_number: 'S', created_at: at(0) }],
  })
})

describe('biometric page', () => {
  it('shows all 2,500 members by name and all 2,500 links newest first', async () => {
    const { props } = await Page()
    expect(props.members).toHaveLength(2500)
    expect(props.members[0].name).toBe('Member 0000')
    expect(props.members[2499].name).toBe('Member 2499')
    expect(props.linked).toHaveLength(2500)
    expect(props.linked[0].pin).toBe('2499')
    expect(props.linked[2499].pin).toBe('0')
    expect(props.punches[0].memberName).toBe('Member 2400')
    expect(props.devices[0].unmapped).toEqual([])
  })

  for (const table of ['members', 'device_user_map']) {
    it(`a failed second page of ${table} is an error, not a short list`, async () => {
      db.fail = c => c.table === table && c.from === 1000
      await expect(Page()).rejects.toThrow(`Could not load biometric data: boom ${table}`)
    })
  }
})
