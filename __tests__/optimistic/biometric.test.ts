import { describe, it, expect } from 'vitest'
import { addDeviceRow, removeDeviceRows, mapRow, unlinkRow, pendingError, type BioState } from '@/app/owner/biometric/optimistic'
import { ActionError } from '@/lib/optimistic/errors'

const device = { id: 'd1', name: 'Front', serial: 'ABC', lastSeenAt: null, commandDialect: 'privilege' as const, unmapped: [{ pin: '7', count: 1, lastPunchedAt: '2026-01-01T00:00:00Z' }] }
const state: BioState = {
  devices: [device],
  linked: [],
  punches: [{ id: 'p1', deviceId: 'd1', pin: '7', punchedAt: '2026-01-01T00:00:00Z', state: 'unmapped', memberName: null }],
}
const member = { id: 'm1', name: 'Asha', memberNumber: 7 }

describe('biometric optimistic state', () => {
  it('mapping moves the ID from unmapped to linked, idempotently', () => {
    const once = mapRow(state, 'd1', '7', member)
    expect(once.devices[0].unmapped).toEqual([])
    expect(once.linked).toHaveLength(1)
    expect(once.punches[0].memberName).toBe('Asha')
    expect(mapRow(once, 'd1', '7', member)).toEqual(once)
  })

  it('unlinking puts the ID back to needs matching', () => {
    const mapped = mapRow(state, 'd1', '7', member)
    const next = unlinkRow(mapped, mapped.linked[0].id)
    expect(next.linked).toEqual([])
    expect(next.devices[0].unmapped).toEqual(device.unmapped)
    expect(next.punches[0].memberName).toBeNull()
    expect(unlinkRow(next, mapped.linked[0].id)).toBe(next)
  })

  it('does not duplicate a device the server already has', () => {
    expect(addDeviceRow(state, { ...device, id: 'optimistic-1' })).toBe(state)
  })

  it('removing a device removes its links', () => {
    const next = removeDeviceRows(mapRow(state, 'd1', '7', member), 'd1')
    expect(next.devices).toEqual([])
    expect(next.linked).toEqual([])
  })

  it('pending-only errors never claim a change was undone', () => {
    expect(pendingError(new ActionError('Device not found.'))).toBe('Device not found.')
    expect(pendingError(new TypeError('Failed to fetch'))).not.toMatch(/undone/)
  })
})
