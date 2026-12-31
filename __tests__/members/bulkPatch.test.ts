import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({
  running: 0, peak: 0, log: [] as string[], fail: new Set<string>(),
}))

vi.mock('@/lib/api/withAuth', () => ({
  isValidUUID: (s: string) => /^[0-9a-f-]{36}$/.test(s),
  withAuth: (_name: string, handler: (req: unknown, ctx: unknown) => unknown) => (req: unknown) => handler(req, {
    gym: { id: 'g' },
    log: { error() {} },
    supabase: {
      from: () => ({
        update: (fields: Record<string, unknown>) => ({
          eq: (_c: string, id: string) => ({
            eq: async () => {
              const tag = `${id.slice(-3)}:${fields.member_number ?? fields.name}`
              state.running++
              state.peak = Math.max(state.peak, state.running)
              state.log.push(`start ${tag}`)
              // Later rows answer sooner, so any reordering shows up.
              await new Promise(r => setTimeout(r, fields.member_number ? 3 : Number(id.slice(-1)) % 3))
              state.log.push(`end ${tag}`)
              state.running--
              return { error: state.fail.has(id) ? { message: 'nope' } : null }
            },
          }),
        }),
      }),
    },
  }),
}))
vi.mock('@/lib/cache', () => ({ deleteCache: async () => {} }))
vi.mock('@/lib/devices/commands', () => ({ syncMembersToDevices: async () => {} }))
vi.mock('server-only', () => ({}))

import { PATCH } from '@/app/api/members/bulk/route'

const id = (n: number) => `00000000-0000-0000-0000-000000000${String(n).padStart(3, '0')}`
const patch = async (updates: unknown[]) => {
  const res = await (PATCH as unknown as (r: NextRequest) => Promise<Response>)(
    new NextRequest('http://x/api/members/bulk', { method: 'PATCH', body: JSON.stringify({ updates }) }))
  return { status: res.status, body: await res.json() }
}

beforeEach(() => { state.running = 0; state.peak = 0; state.log = []; state.fail = new Set() })

describe('bulk member PATCH', () => {
  it('runs plain updates in parallel, never more than 10 at once', async () => {
    const res = await patch(Array.from({ length: 35 }, (_, i) => ({ id: id(i), name: `n${i}` })))
    expect(res).toEqual({ status: 200, body: { success: true, data: { updated: 35 } } })
    expect(state.peak).toBe(10)
  })

  it('keeps member_number changes and repeated ids one after another, in input order', async () => {
    await patch([
      { id: id(1), member_number: 11 }, { id: id(2), name: 'a' }, { id: id(3), member_number: 12 },
      { id: id(4), name: 'first' }, { id: id(5), name: 'b' }, { id: id(4), name: 'second' },
    ])
    const serial = state.log.filter(l => /:(11|12|first|second)$/.test(l))
    expect(serial).toEqual([
      'start 001:11', 'end 001:11', 'start 003:12', 'end 003:12',
      'start 004:first', 'end 004:first', 'start 004:second', 'end 004:second',
    ])
    expect(state.peak).toBeLessThanOrEqual(10)
  })

  it('reports errors in input order', async () => {
    state.fail = new Set([id(1), id(2), id(4)])
    const res = await patch([
      { id: id(1), member_number: 5 }, { id: id(2), name: 'x' }, { id: 'bad' },
      { id: id(4), name: 'y' }, { id: id(3), age: 999 }, { id: id(6), name: 'ok' },
    ])
    expect(res.status).toBe(207)
    expect(res.body.error.message).toBe([
      `Failed to update ${id(1)}`, `Failed to update ${id(2)}`, 'Invalid member id',
      `Failed to update ${id(4)}`, `Invalid field values for ${id(3)}`,
    ].join('; '))
    expect(res.body.data).toEqual({ updated: 1, failed: 5 })
  })
})
