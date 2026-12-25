import { describe, expect, it } from 'vitest'
import { profileFromPatch, toOnboardingPatch } from '@/app/owner/account/profileState'

const form = { gymType: 'Gym', gymCity: 'Chennai', gymPhone: '9876543210', gymAddress: '', openingYear: '2019', branchCount: '' }

describe('gym info optimistic patch', () => {
  it('clears empty fields and parses numbers', () => {
    expect(toOnboardingPatch(form)).toEqual({
      gymType: 'Gym', city: 'Chennai', phone: '9876543210', address: null, openingYear: 2019, branchCount: 1,
    })
  })

  it('shows what was sent, including cleared fields, and is idempotent', () => {
    const fields = profileFromPatch(toOnboardingPatch(form))
    const apply = (p: typeof form & { name: string }) => ({ ...p, ...fields })
    const once = apply({ ...form, gymAddress: 'old address', name: 'Iron' })
    expect(once).toEqual({ ...form, branchCount: '1', name: 'Iron' })
    expect(apply(once)).toEqual(once)
  })
})
