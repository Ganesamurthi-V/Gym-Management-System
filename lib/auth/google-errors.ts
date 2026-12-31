// `?error=` codes that /api/auth/google/* redirects to /auth/login with when the Google round trip fails.
const GOOGLE_SIGN_IN_ERRORS: Record<string, string> = {
  // The state check failed: the attempt timed out, cookies were blocked, or it finished in another tab or browser.
  google_state: "Google sign-in didn't finish. Please try again.",
  google_cancelled: 'Google sign-in was cancelled.',
  google_failed: 'We could not sign you in with Google. Please try again.',
  google_member: 'This email is registered as a gym member. Please use a different Google account.',
  google_unavailable: 'Google sign-in is not available right now. Please use email.',
}

/** The message for a Google sign-in error code, or null. Own keys only, so `?error=constructor` is not a hit. */
export function googleSignInErrorMessage(code: string | null): string | null {
  if (!code || !Object.prototype.hasOwnProperty.call(GOOGLE_SIGN_IN_ERRORS, code)) return null
  return GOOGLE_SIGN_IN_ERRORS[code]
}
