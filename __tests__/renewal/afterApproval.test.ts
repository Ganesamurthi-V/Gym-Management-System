import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const m = vi.hoisted(() => ({ sync: vi.fn(async () => {}) }))

vi.mock('@/lib/devices/commands', () => ({ syncMemberToDevices: m.sync }))
vi.mock('@/lib/cache', () => ({ deleteCache: vi.fn(async () => {}) }))
vi.mock('@/lib/whatsapp/automation', () => ({ sendRenewalMessage: vi.fn(), cancelReminderCycles: vi.fn() }))
vi.mock('@/lib/push/publish', () => ({ publishPushJob: vi.fn(async () => {}) }))

import { runAfterApproval } from '@/lib/renewal/afterApproval'

const dbWithPhone = (phone: string | null) => {
  const c: Record<string, unknown> = {}
  for (const k of ['select', 'eq']) c[k] = () => c
  c.maybeSingle = async () => ({ data: { id: 'mem-1', name: 'Ann', phone }, error: null })
  return { from: () => c } as unknown as SupabaseClient
}
const common = { gymId: 'gym-1', gymName: 'Iron Gym', memberId: 'mem-1', pushRef: 'ref', log: { error: vi.fn() } }
const renewal = { kind: 'renewal' as const, plan: 'monthly', endDate: '2027-01-03', previousEndDate: '2026-11-30' }

beforeEach(() => vi.clearAllMocks())

describe('runAfterApproval: biometric devices', () => {
  it.each(['9876543210', null])('puts a renewing member (phone %s) back on the devices once', async phone => {
    await runAfterApproval({ ...common, ...renewal, db: dbWithPhone(phone) })
    expect(m.sync).toHaveBeenCalledTimes(1)
    expect(m.sync).toHaveBeenCalledWith('gym-1', 'mem-1', 'add')
  })

  it('does not touch the devices for a due payment', async () => {
    await runAfterApproval({ ...common, kind: 'due', db: dbWithPhone('9876543210') })
    expect(m.sync).not.toHaveBeenCalled()
  })
})
