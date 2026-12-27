// Pure `apply` functions for the Biometric page. No framework imports so they are unit tested.
import { patchById, removeById } from '@/lib/optimistic/core'
import { ActionError } from '@/lib/optimistic/errors'
import { groupUnmapped } from '@/lib/devices/ui'
import type { DeviceRow, LinkedRow, PunchRow, MemberOption } from './BiometricClient'

export type BioState = { devices: DeviceRow[]; linked: LinkedRow[]; punches: PunchRow[] }

export function addDeviceRow(s: BioState, row: DeviceRow): BioState {
  // The server list may already hold the real device (same serial, its own id).
  if (s.devices.some(d => d.id === row.id || d.serial === row.serial)) return s
  return { ...s, devices: [...s.devices, row] }
}

export function patchDevice(s: BioState, id: string, fields: Partial<DeviceRow>): BioState {
  return { ...s, devices: patchById(s.devices, id, fields) }
}

export function removeDeviceRows(s: BioState, id: string): BioState {
  return { ...s, devices: removeById(s.devices, id), linked: s.linked.filter(l => l.deviceId !== id) }
}

export function patchLinked(s: BioState, id: string, fields: Partial<LinkedRow>): BioState {
  return { ...s, linked: patchById(s.linked, id, fields) }
}

/** Punch names come from the current link for that device ID, so they move with it. */
function renamePunches(punches: PunchRow[], deviceId: string, pin: string, memberName: string | null): PunchRow[] {
  return punches.map(p => (p.deviceId === deviceId && p.pin === pin ? { ...p, memberName } : p))
}

export function mapRow(s: BioState, deviceId: string, pin: string, member: MemberOption): BioState {
  const linked = s.linked.some(l => l.deviceId === deviceId && l.pin === pin)
    ? s.linked
    : [{ id: `optimistic-map-${deviceId}-${pin}`, deviceId, pin, memberName: member.name, memberNumber: member.memberNumber, blocked: false }, ...s.linked]
  return {
    devices: s.devices.map(d => (d.id === deviceId ? { ...d, unmapped: d.unmapped.filter(u => u.pin !== pin) } : d)),
    linked,
    punches: renamePunches(s.punches, deviceId, pin, member.name),
  }
}

/** The ID goes back to "Needs matching" when it has punches we know about. */
export function unlinkRow(s: BioState, mapId: string): BioState {
  const row = s.linked.find(l => l.id === mapId)
  if (!row) return s
  const found = groupUnmapped(
    s.punches.filter(p => p.deviceId === row.deviceId && p.pin === row.pin)
      .map(p => ({ device_id: p.deviceId, pin: p.pin, punched_at: p.punchedAt })),
  ).get(row.deviceId) ?? []
  return {
    devices: s.devices.map(d => (d.id === row.deviceId && !d.unmapped.some(u => u.pin === row.pin)
      ? { ...d, unmapped: [...found, ...d.unmapped] } : d)),
    linked: removeById(s.linked, mapId),
    punches: renamePunches(s.punches, row.deviceId, row.pin, null),
  }
}

/** For actions that only show a pending state: nothing was changed on screen, so nothing was "undone". */
export function pendingError(err: unknown): string {
  return err instanceof ActionError ? err.message : 'Could not connect. Check your internet and try again.'
}
