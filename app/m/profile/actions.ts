'use server'

/**
 * Server Actions for the member Profile page.
 */

import { z } from 'zod'
import { getServerClient } from '@/lib/supabase/server'
import { getAuthUser } from '@/lib/dal'
import { getMemberAccessState } from '@/lib/member/member-data'
import { checkRateLimit } from '@/lib/rateLimit'

export type LeaderboardVisibilityResult =
  | { success: true; visible: boolean }
  | { success: false; error: string }

export type MemberDetailsResult = { success: true } | { success: false; error: string }

/** A real person flips this a few times at most; anything faster is a script. */
const VISIBILITY_CHANGES_PER_MINUTE = 10

/**
 * The member's own "show me on the gym leaderboard" choice.
 *
 * Takes only the boolean. WHICH member is decided inside
 * `set_leaderboard_visibility()` from `auth.uid()`, so there is no member or
 * gym id here for a caller to tamper with, and an owner calling this changes
 * nothing (the function updates only a row linked to the caller's own login).
 *
 * A Server Action rather than a route handler: Next.js checks the Origin of
 * every action POST, which covers CSRF without the X-Requested-With plumbing.
 */
export async function setLeaderboardVisibility(visible: unknown): Promise<LeaderboardVisibilityResult> {
  const parsed = z.boolean().safeParse(visible)
  if (!parsed.success) return { success: false, error: 'Invalid value.' }

  // Local JWT verification (~1 ms); PostgREST verifies the token again for the RPC.
  const { user } = await getAuthUser()
  if (!user) return { success: false, error: 'Please sign in again.' }

  // Server actions are reachable without rendering any page, so the plan gate repeats here.
  if ((await getMemberAccessState()).state !== 'ok') {
    return { success: false, error: "The member app is not available on your gym's plan." }
  }

  try {
    const { allowed } = await checkRateLimit(user.id, 'MEMBER_LEADERBOARD_VISIBILITY', VISIBILITY_CHANGES_PER_MINUTE)
    if (!allowed) return { success: false, error: 'Too many changes. Please wait a minute.' }
  } catch {
    // Fail open when Upstash is not configured (local dev) or unreachable: this
    // only edits the caller's own preference.
  }

  const supabase = await getServerClient()
  const { data, error } = await supabase.rpc('set_leaderboard_visibility', { p_visible: parsed.data })

  if (error) {
    console.error('[setLeaderboardVisibility] failed', { code: error.code, message: error.message })
    return { success: false, error: 'Could not save. Please try again.' }
  }
  // NULL: no member row is linked to this login, so nothing was updated.
  if (typeof data !== 'boolean') return { success: false, error: 'Could not save. Please try again.' }

  return { success: true, visible: data }
}

const phone = z.string().transform((v) => v.replace(/\D/g, ''))
const detailsSchema = z.object({
  email: z.union([z.literal(''), z.string().trim().max(254).email('Check the email address.')]),
  area: z.string().trim().max(100, 'Area is too long.'),
  emergencyName: z.string().trim().max(100, 'Name is too long.'),
  emergencyPhone: phone.pipe(z.string().regex(/^(\d{10})?$/, 'Emergency phone needs 10 digits.')),
})

export type MemberDetails = z.input<typeof detailsSchema>

/**
 * The member's own contact details. Like the switch above, `update_my_details()` finds the member from
 * `auth.uid()`; the email here is only the contact address, never the login. The phone number is left out on
 * purpose: the gym's WhatsApp reminders go to it, so only the gym desk changes it.
 */
export async function updateMyDetails(details: unknown): Promise<MemberDetailsResult> {
  const parsed = detailsSchema.safeParse(details)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? 'Check your details.' }

  const { user } = await getAuthUser()
  if (!user) return { success: false, error: 'Please sign in again.' }
  if ((await getMemberAccessState()).state !== 'ok') {
    return { success: false, error: "The member app is not available on your gym's plan." }
  }

  try {
    const { allowed } = await checkRateLimit(user.id, 'MEMBER_EDIT_DETAILS', VISIBILITY_CHANGES_PER_MINUTE)
    if (!allowed) return { success: false, error: 'Too many changes. Please wait a minute.' }
  } catch {
    // Fail open, as above.
  }

  const d = parsed.data
  const supabase = await getServerClient()
  const { data, error } = await supabase.rpc('update_my_details', {
    p_email: d.email, p_area: d.area, p_emergency_name: d.emergencyName, p_emergency_phone: d.emergencyPhone,
  })
  if (error) {
    console.error('[updateMyDetails] failed', { code: error.code, message: error.message })
    return { success: false, error: 'Could not save. Please try again.' }
  }
  if (data !== true) return { success: false, error: 'Could not save. Please try again.' }
  return { success: true }
}
