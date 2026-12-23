import { describe, expect, it } from 'vitest'
import {
  applyRowAction,
  deleteEvent,
  giveReward,
  markBusy,
  pickKeys,
  unwrapMessage,
  type Completion,
  type EventsData,
  type PortalRow,
} from '@/features/member-app/utils/optimistic'
import { appUseStatus, summarise } from '@/features/member-app/utils/appStatus'
import { applyPatches, type Patch } from '@/lib/optimistic/core'

const row = (memberId: string, over: Partial<PortalRow> = {}): PortalRow => ({
  memberId,
  memberName: memberId,
  memberNumber: 1,
  phone: '9000000000',
  portalStatus: 'enabled',
  invitationStatus: 'activated',
  activatedOn: null,
  lastLogin: null,
  suspended: false,
  ...over,
})

const patch = <T,>(id: number, apply: (v: T) => T): Patch<T> => ({ id, key: String(id), apply, status: 'pending' })

describe('portal rows', () => {
  const server = [row('a'), row('b'), row('c', { invitationStatus: 'not_sent', portalStatus: 'not_invited' })]

  it('keeps the other row blocked when one of two blocks fails', () => {
    const blockA = patch<PortalRow[]>(1, v => applyRowAction(v, ['a'], 'suspend_access'))
    const blockB = patch<PortalRow[]>(2, v => applyRowAction(v, ['b'], 'suspend_access'))
    const both = applyPatches(server, [blockA, blockB])
    expect(summarise(both).blocked).toBe(2)
    const afterAFails = applyPatches(server, [blockB])
    expect(afterAFails.map(appUseStatus)).toEqual(['using', 'blocked', 'not_invited'])
    expect(summarise(afterAFails).using).toBe(1)
  })

  it('unblocking a never-invited member shows them as not invited, and applying twice changes nothing', () => {
    const blocked = applyRowAction(server, ['c'], 'suspend_access')
    const once = applyRowAction(blocked, ['c'], 'reactivate_access')
    expect(once[2]).toMatchObject({ portalStatus: 'not_invited', suspended: false })
    expect(applyRowAction(once, ['c'], 'reactivate_access')).toEqual(once)
  })

  it('marks a sending row without claiming it was invited', () => {
    const sending = markBusy(server, ['c'], 'sending')
    expect(sending[2].busy).toBe('sending')
    expect(appUseStatus(sending[2])).toBe('not_invited')
    expect(applyRowAction(sending, ['c'], 'send_invitation')[2]).toMatchObject({ busy: undefined, invitationStatus: 'pending' })
  })
})

describe('server action results', () => {
  it('throws the action message', () => {
    expect(() => unwrapMessage({ success: false, message: 'The leader has changed.' })).toThrow('The leader has changed.')
  })

  it('takes only the saved fields from the stored settings', () => {
    expect(pickKeys({ weeklyPrize: 'Shaker', xpPerCheckin: 10 }, { weeklyPrize: 'x' })).toEqual({ weeklyPrize: 'Shaker' })
  })
})

describe('events', () => {
  const completion = (memberId: string): Completion => ({
    memberId, memberName: memberId, memberPhone: null, completedAt: '2026-12-01T00:00:00Z',
    xpAwarded: 0, rewardText: 'Shaker', rewardGivenAt: null,
  })
  const data = {
    events: [{ id: 'e', pendingRewardCount: 2, isActive: true }],
    completions: { e: [completion('a'), completion('b')] },
  } as unknown as EventsData

  it('recounts rewards so one failed hand-over leaves the other counted', () => {
    const giveA = patch<EventsData>(1, v => giveReward(v, 'e', 'a', 't', true))
    const giveB = patch<EventsData>(2, v => giveReward(v, 'e', 'b', 't', true))
    expect(applyPatches(data, [giveA, giveB]).events[0].pendingRewardCount).toBe(0)
    const onlyB = applyPatches(data, [giveB])
    expect(onlyB.events[0].pendingRewardCount).toBe(1)
    expect(onlyB.completions.e[0].rewardGivenAt).toBeNull()
  })

  it('pauses instead of removing when the server says so', () => {
    expect(deleteEvent(data, 'e', 'deactivated').events[0]).toMatchObject({ id: 'e', isActive: false })
    expect(deleteEvent(data, 'e', 'deleted').events).toEqual([])
  })
})
