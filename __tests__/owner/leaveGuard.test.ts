import { describe, expect, it } from 'vitest'
import { hasUnsavedMemberInput, isInAppNavigationAway, isLeaveGuardState, LEAVE_GUARD_STATE_KEY } from '@/lib/owner/leave-guard'

const blank = { name: '', phone: '', gender: '', age: '', date_of_birth: '', area: '' }

describe('hasUnsavedMemberInput', () => {
  it('is false for an untouched form', () => {
    expect(hasUnsavedMemberInput(blank)).toBe(false)
  })

  it('ignores whitespace only', () => {
    expect(hasUnsavedMemberInput({ ...blank, name: '   ' })).toBe(false)
  })

  it('is true once any personal field has text', () => {
    expect(hasUnsavedMemberInput({ ...blank, phone: '98' })).toBe(true)
    expect(hasUnsavedMemberInput({ ...blank, gender: 'female' })).toBe(true)
  })
})

describe('isInAppNavigationAway', () => {
  const here = 'https://app.example.in/owner/members/new'

  it('is true for another page in the app', () => {
    expect(isInAppNavigationAway('/owner/dashboard', here)).toBe(true)
    expect(isInAppNavigationAway('https://app.example.in/owner/members', here)).toBe(true)
  })

  it('is true when only the query changes', () => {
    expect(isInAppNavigationAway('/owner/members/new?x=1', here)).toBe(true)
  })

  it('is false for the same page or a hash on it', () => {
    expect(isInAppNavigationAway('/owner/members/new', here)).toBe(false)
    expect(isInAppNavigationAway('#plan', here)).toBe(false)
  })

  it('leaves other sites to the browser prompt', () => {
    expect(isInAppNavigationAway('https://wa.me/91', here)).toBe(false)
  })

  it('is false for an address it cannot read', () => {
    expect(isInAppNavigationAway('http://[bad', here)).toBe(false)
  })
})

describe('isLeaveGuardState', () => {
  it('is false for a plain or missing history state', () => {
    expect(isLeaveGuardState(null)).toBe(false)
    expect(isLeaveGuardState(undefined)).toBe(false)
    expect(isLeaveGuardState({ __NA: true })).toBe(false)
  })

  it('is true for the guard entry, which keeps the router state beside the flag', () => {
    expect(isLeaveGuardState({ __NA: true, [LEAVE_GUARD_STATE_KEY]: true })).toBe(true)
  })
})
