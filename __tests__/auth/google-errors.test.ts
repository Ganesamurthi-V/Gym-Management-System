import { describe, it, expect } from 'vitest'
import { googleSignInErrorMessage } from '@/lib/auth/google-errors'

describe('googleSignInErrorMessage', () => {
  it('explains a failed state check without calling it an expired link', () => {
    expect(googleSignInErrorMessage('google_state')).toBe("Google sign-in didn't finish. Please try again.")
  })

  it.each(['google_cancelled', 'google_failed', 'google_member', 'google_unavailable'])('has a message for %s', (code) => {
    expect(googleSignInErrorMessage(code)).toEqual(expect.any(String))
  })

  it.each([null, '', 'blocked', 'not_member', 'constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'returns null for %s',
    (code) => {
      expect(googleSignInErrorMessage(code)).toBeNull()
    },
  )
})
