// What the account page shows about the gym, and the gym-info form that edits part of it.
// Framework-free so it is unit tested.

export type GymInfoForm = {
  gymType: string
  gymCity: string
  gymPhone: string
  gymAddress: string
  openingYear: string
  branchCount: string
}

export type GymProfile = GymInfoForm & { name: string }

/** The body sent as `onboarding_data`: empty fields clear the stored value. */
export function toOnboardingPatch(form: GymInfoForm) {
  return {
    gymType:     form.gymType     || null,
    city:        form.gymCity     || null,
    phone:       form.gymPhone    || null,
    address:     form.gymAddress  || null,
    openingYear: form.openingYear ? parseInt(form.openingYear) : null,
    branchCount: form.branchCount ? parseInt(form.branchCount) : 1,
  }
}

/** The same patch as the page will read it back, so the guess matches the refreshed values. */
export function profileFromPatch(patch: ReturnType<typeof toOnboardingPatch>): GymInfoForm {
  return {
    gymType:     patch.gymType ?? '',
    gymCity:     patch.city ?? '',
    gymPhone:    patch.phone ?? '',
    gymAddress:  patch.address ?? '',
    openingYear: patch.openingYear ? String(patch.openingYear) : '',
    branchCount: patch.branchCount ? String(patch.branchCount) : '1',
  }
}
