import { describe, expect, it } from 'vitest'
import { assignMembers, unassignMembers, type Assignments } from '@/components/programs/assignments'
import { applyPatches, type Patch } from '@/lib/optimistic/core'

const server: Assignments = { assigned: ['a'], saving: [] }
const patch = (id: number, apply: (v: Assignments) => Assignments): Patch<Assignments> =>
  ({ id, key: String(id), apply, status: 'pending' })

describe('program assignments', () => {
  it('rolls back only the batch that failed', () => {
    const addB = patch(1, v => assignMembers(v, ['b'], true))
    const addC = patch(2, v => assignMembers(v, ['c'], true))
    expect(applyPatches(server, [addB, addC])).toEqual({ assigned: ['a', 'b', 'c'], saving: ['b', 'c'] })
    expect(applyPatches(server, [addC])).toEqual({ assigned: ['a', 'c'], saving: ['c'] })
  })

  it('is safe to apply twice, and a removal does not disturb an addition', () => {
    const once = unassignMembers(assignMembers(server, ['b']), ['a'])
    expect(unassignMembers(assignMembers(once, ['b']), ['a'])).toEqual(once)
    expect(once.assigned).toEqual(['b'])
  })
})
