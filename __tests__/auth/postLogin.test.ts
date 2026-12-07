import { describe, it, expect } from 'vitest'
import { ownerPostLoginTarget } from '@/lib/auth/post-login'
import { isSessionRefreshOnlyPath } from '@/lib/protected-routes'

const CONSENT = '/oauth/consent?authorization_id=abc12345-def'

describe('ownerPostLoginTarget', () => {
  it('returns to the consent page when next is a valid consent URL', () => {
    expect(ownerPostLoginTarget('/owner/dashboard', CONSENT)).toBe(CONSENT)
  })

  it('keeps the default for everything else', () => {
    for (const next of [
      null,
      undefined,
      '',
      '/owner/members',
      '/m/home',
      'https://evil.com/oauth/consent?authorization_id=abc12345',
      '//evil.com/oauth/consent?authorization_id=abc12345',
      '/oauth/consent',
      '/oauth/consent?authorization_id=x',
      '/oauth/consent/../../x?authorization_id=abc12345',
      '/oauth/consentx?authorization_id=abc12345',
    ]) {
      expect(ownerPostLoginTarget('/owner/dashboard', next)).toBe('/owner/dashboard')
    }
  })

  it('does not skip onboarding or phone setup', () => {
    expect(ownerPostLoginTarget('/owner/onboarding', CONSENT)).toBe('/owner/onboarding')
    expect(ownerPostLoginTarget('/auth/add-phone', CONSENT)).toBe('/auth/add-phone')
  })
})

describe('isSessionRefreshOnlyPath', () => {
  it('matches only the consent page', () => {
    expect(isSessionRefreshOnlyPath('/oauth/consent')).toBe(true)
    expect(isSessionRefreshOnlyPath('/oauth/other')).toBe(false)
    expect(isSessionRefreshOnlyPath('/owner/dashboard')).toBe(false)
    expect(isSessionRefreshOnlyPath('/auth/login')).toBe(false)
  })
})
