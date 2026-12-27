import { describe, expect, it } from 'vitest'
import {
  applyPatches, dropPatch, isKeyPending, isTempId, patchById, removeById, settlePatch, tempId, upsertBy,
  type Patch,
} from '@/lib/optimistic/core'

type Row = { id: string; on: boolean }
const server: Row[] = [{ id: 'a', on: true }, { id: 'b', on: true }]
const hideA: Patch<Row[]> = { id: 1, key: 'a', status: 'pending', apply: (l) => patchById(l, 'a', { on: false }) }
const deleteB: Patch<Row[]> = { id: 2, key: 'b', status: 'pending', apply: (l) => removeById(l, 'b') }

describe('optimistic core', () => {
  it('shows server value plus patches, and never mutates the server value', () => {
    expect(applyPatches(server, [hideA, deleteB])).toEqual([{ id: 'a', on: false }])
    expect(server).toEqual([{ id: 'a', on: true }, { id: 'b', on: true }])
  })

  it('rolls back one change without undoing another that overlapped it', () => {
    expect(applyPatches(server, dropPatch([hideA, deleteB], 1))).toEqual([{ id: 'a', on: true }])
    expect(applyPatches(server, dropPatch([hideA, deleteB], 2))).toEqual([{ id: 'a', on: false }, { id: 'b', on: true }])
  })

  it('rolls back to the newest server value, not the one from when the user tapped', () => {
    const newer = [{ id: 'a', on: true }, { id: 'c', on: true }]
    expect(applyPatches(newer, dropPatch([hideA], 1))).toEqual(newer)
  })

  it('keeps a confirmed change on screen until fresh data arrives', () => {
    const settled = settlePatch([hideA, deleteB], 1)
    expect(isKeyPending(settled, 'a')).toBe(false)
    expect(applyPatches(server, settled)[0]).toEqual({ id: 'a', on: false })
  })

  it('swaps a placeholder row for the stored one, with no duplicate once the server lists it', () => {
    const temp = tempId()
    const add: Patch<Row[]> = { id: 3, key: 'new', status: 'pending', apply: (l) => upsertBy(l, { id: temp, on: true }) }
    expect(applyPatches(server, [add]).map((r) => r.id)).toEqual([temp, 'a', 'b'])
    const real = { id: 'z', on: true }
    const settled = settlePatch([add], 3, (l) => upsertBy(l, real))
    expect(applyPatches(server, settled).map((r) => r.id)).toEqual(['z', 'a', 'b'])
    expect(applyPatches([...server, real], settled).map((r) => r.id)).toEqual(['a', 'b', 'z'])
  })

  it('applies patches safely to server data that already contains the change', () => {
    const already = [{ id: 'a', on: false }]
    expect(applyPatches(already, [hideA, deleteB])).toEqual(already)
  })

  it('marks placeholder ids so they are never linked to or sent to the API', () => {
    expect(isTempId(tempId())).toBe(true)
    expect(tempId()).not.toBe(tempId())
    expect(isTempId('3f0c1c2e-0000-4000-8000-000000000000')).toBe(false)
  })
})
