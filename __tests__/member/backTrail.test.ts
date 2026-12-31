import { describe, expect, it } from 'vitest'
import { backFrom, nextTrail, recordPath, rememberView, rootTab, type Trail } from '@/lib/member/backTrail'

const walk = (...paths: string[]) => paths.reduce<{ t: Trail; at: string | null }>((s, p) => ({ t: nextTrail(s.t, s.at, p), at: p }), { t: {}, at: null }).t

describe('member back trail', () => {
  it('goes back to the screen it was opened from', () => {
    expect(walk('/m/profile', '/m/membership/renew')['/m/membership/renew']).toBe('/m/profile')
    expect(walk('/m/home', '/m/membership/renew')['/m/membership/renew']).toBe('/m/home')
    expect(walk('/m/progress', '/m/notifications')['/m/notifications']).toBe('/m/progress')
  })
  it('retraces two steps without looping', () => {
    const t = walk('/m/profile', '/m/membership', '/m/membership/renew', '/m/membership')
    expect(t['/m/membership']).toBe('/m/profile')
  })
  it('skips a finished checkout: paying from Home, then opening Membership, goes back to Home', () => {
    const t = walk('/m/home', '/m/membership/renew', '/m/membership', '/m/membership/renew')
    expect(t['/m/membership']).toBe('/m/home')
    expect(t['/m/membership/renew']).toBe('/m/membership')
  })
  it('returns to the tab that was open', () => {
    recordPath('/m/progress')
    rememberView('/m/progress', '/m/progress?tab=body')
    recordPath('/m/progress/entries')
    expect(backFrom('/m/progress/entries')).toBe('/m/progress?tab=body')
  })
  it('remembers nothing for the menu tabs', () => {
    expect(walk('/m/home', '/m/workout', '/m/rewards')).toEqual({})
  })
  it('finds the menu tab a screen was reached from', () => {
    const t = walk('/m/profile', '/m/membership', '/m/membership/renew')
    expect(rootTab(t, '/m/membership/renew')).toBe('/m/profile')
    expect(rootTab(t, '/m/attendance')).toBeNull()
  })
})
