import { describe, expect, it } from 'vitest'
import { GymFlowAPIError } from '@/lib/api/client'
import {
  addRenewal, appendRows, failedIdsFrom, once, patchMembers, plainError, removeMembers, renewMemberRow,
  type MembersData,
} from '@/lib/optimistic/members'
import type { MemberWithStatus, Membership } from '@/types'

const row = (id: string, name = id): MemberWithStatus => ({
  id, name, gym_id: 'g', member_number: 1, phone: '9876543210', pending_amount: 0, created_at: '2026-01-01',
  latest_membership: null, status: 'expired', days_remaining: -999,
})
const data = (): MembersData => ({ rows: [row('a'), row('b'), row('c')], total: 500 })

const membership = (id: string, over: Partial<Membership> = {}): Membership => ({
  id, member_id: 'a', gym_id: 'g', plan: 'monthly', start_date: '2099-01-01', end_date: '2099-02-01',
  amount: 1500, admission_fee: 0, payment_mode: 'cash', created_at: '2099-01-01T00:00:00Z', ...over,
})

describe('removeMembers', () => {
  it('moves the total with the rows and can be applied twice', () => {
    const once_ = removeMembers(data(), ['a', 'b'])
    expect(once_.rows.map((r) => r.id)).toEqual(['c'])
    expect(once_.total).toBe(498)
    expect(removeMembers(once_, ['a', 'b'])).toEqual(once_)
  })

  it('leaves the total alone for a member that is not loaded', () => {
    expect(removeMembers(data(), ['zz']).total).toBe(500)
  })

  it('dropping the patch brings the row back: the source is untouched', () => {
    const source = data()
    removeMembers(source, ['a'])
    expect(source.rows).toHaveLength(3)
  })
})

describe('patchMembers and renewMemberRow', () => {
  it('changes only the named rows', () => {
    const next = patchMembers(data(), { b: { name: 'Bala', pending_amount: 200 } })
    expect(next.rows.map((r) => r.name)).toEqual(['a', 'Bala', 'c'])
    expect(next.rows[1].pending_amount).toBe(200)
    expect(next.total).toBe(500)
  })

  it('a renewal moves the badge and days with the membership', () => {
    const next = renewMemberRow(data(), 'a', membership('m'))
    expect(next.rows[0].status).toBe('active')
    expect(next.rows[0].days_remaining).toBeGreaterThan(0)
    expect(next.rows[1].status).toBe('expired')
  })
})

describe('addRenewal', () => {
  const old = membership('old', { start_date: '2098-01-01', end_date: '2098-02-01' })

  it('adds the placeholder once', () => {
    const next = addRenewal([old], membership('tmp'), ['old'])
    expect(next.map((m) => m.id)).toEqual(['tmp', 'old'])
    expect(addRenewal(next, membership('tmp'), ['old'])).toEqual(next)
  })

  it('does not duplicate a renewal a poll already delivered', () => {
    const server = [membership('real'), old]
    expect(addRenewal(server, membership('tmp'), ['old'])).toBe(server)
  })

  it('keeps five rows', () => {
    const five = ['1', '2', '3', '4', '5'].map((id) => membership(id, { amount: Number(id) }))
    expect(addRenewal(five, membership('tmp'), five.map((m) => m.id))).toHaveLength(5)
  })
})

describe('helpers', () => {
  it('appendRows skips rows already held', () => {
    expect(appendRows([row('a')], [row('a'), row('b')]).map((r) => r.id)).toEqual(['a', 'b'])
  })

  it('failedIdsFrom reads the ids out of a partial failure', () => {
    // The server's ids are UUIDs, so a plain substring match cannot hit by accident.
    const [a, b, c] = ['11111111-aaaa', '22222222-bbbb', '33333333-cccc']
    expect(failedIdsFrom(`Failed to update ${b}; Invalid field values for ${c}`, [a, b, c])).toEqual([b, c])
  })

  it('once runs the request a single time for both scopes', async () => {
    let calls = 0
    const save = once(async () => ++calls)
    expect(await Promise.all([save(), save()])).toEqual([1, 1])
    expect(calls).toBe(1)
  })

  it('plainError never shows browser internals', () => {
    expect(plainError(new TypeError('Failed to fetch'))).toMatch(/Could not connect/)
    expect(plainError(new SyntaxError('Unexpected token <'))).toBe('Something went wrong. Please try again.')
    expect(plainError(new GymFlowAPIError(409, 'CONFLICT', 'GF0001 is already taken'))).toBe('GF0001 is already taken')
  })
})
