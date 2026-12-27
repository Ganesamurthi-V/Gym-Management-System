/**
 * Pure rules for the "leave without saving?" prompt on the Add member form.
 *
 * Kept framework-free so they are unit tested; the React wiring is in
 * lib/hooks/useUnsavedChangesWarning.ts.
 */

export const UNSAVED_MEMBER_MESSAGE = 'This member is not saved yet. Leave this page and lose what you typed?'

/**
 * True once the owner has typed something of their own into the personal step. Member ID, plan, fee and start
 * date are left out on purpose: the form prefills them from the gym's settings, so counting them would prompt an
 * owner who opened the form and typed nothing.
 */
export function hasUnsavedMemberInput(form: {
  name: string
  phone: string
  gender: string
  age: string
  date_of_birth: string
  area: string
}): boolean {
  return [form.name, form.phone, form.gender, form.age, form.date_of_birth, form.area].some(v => v.trim() !== '')
}

/**
 * Whether following a link would take the owner off the current page inside the app. Other origins are left to
 * the browser's own beforeunload prompt, and links that only change the hash keep the form on screen.
 */
export function isInAppNavigationAway(href: string, current: string): boolean {
  let target: URL
  let here: URL
  try {
    here = new URL(current)
    target = new URL(href, here)
  } catch {
    return false
  }
  if (target.origin !== here.origin) return false
  return target.pathname !== here.pathname || target.search !== here.search
}

/** Marks the extra history entry that lets the browser back button ask before leaving. */
export const LEAVE_GUARD_STATE_KEY = '__gfLeaveGuard'

/** Whether a history.state is the guard entry already, so it is not pushed twice. */
export function isLeaveGuardState(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as Record<string, unknown>)[LEAVE_GUARD_STATE_KEY] === true
}
