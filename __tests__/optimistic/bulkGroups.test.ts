import { describe, expect, it, vi } from 'vitest'
import { BULK_GROUP, inGroups } from '@/lib/optimistic/members'

const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}` }))

describe('inGroups', () => {
  it('sends 450 as 200, 200 and 50, in order', async () => {
    const send = vi.fn(async (_group: { id: string }[]) => [] as string[])
    expect(await inGroups(people(450), send)).toEqual({ failed: [], reason: null })
    expect(send.mock.calls.map(([g]) => g.length)).toEqual([BULK_GROUP, BULK_GROUP, 50])
    expect(send.mock.calls[1][0][0].id).toBe('m200')
  })

  it('stops at the first group that fails and reports it and the rest as not saved', async () => {
    const down = new Error('down')
    const send = vi.fn(async (g: { id: string }[]) => { if (g[0].id === 'm200') throw down; return ['m3'] })
    const { failed, reason } = await inGroups(people(450), send)
    expect(send).toHaveBeenCalledTimes(2)
    expect(reason).toBe(down)
    expect(failed).toHaveLength(251)
    expect(failed.slice(0, 2)).toEqual(['m3', 'm200'])
  })

  it('throws when nothing was saved, so everything is undone', async () => {
    await expect(inGroups(people(250), async () => { throw new Error('down') })).rejects.toThrow('down')
  })
})
