'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getAuthUser, getGymCore } from '@/lib/dal'
import { roleFromClaims } from '@/lib/auth/roles'
import { isAllowedRedirectUrl } from '@/lib/mcp/consent'
import { apiLogger } from '@/lib/logger'

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/)

function back(id: string, error: string): never {
  redirect(`/oauth/consent?authorization_id=${encodeURIComponent(id)}&error=${error}`)
}

/**
 * Server actions are public POST endpoints, so everything the page checked is checked again here:
 * signed-in owner with a gym, and a redirect target on the allowlist. The authorization id is
 * opaque and Supabase binds it to the signed-in user, so a forged id cannot approve for someone else.
 */
async function decide(formData: FormData, decision: 'approve' | 'deny') {
  const parsed = idSchema.safeParse(formData.get('authorization_id'))
  if (!parsed.success) redirect('/oauth/consent?error=invalid')
  const id = parsed.data
  const log = apiLogger('OAUTH_CONSENT')

  const { user } = await getAuthUser()
  if (!user) redirect(`/auth/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${id}`)}`)
  if (roleFromClaims(user) === 'member') back(id, 'member')
  const { gym } = await getGymCore(user.id)
  if (!gym) back(id, 'no_gym')

  const supabase = await createClient()
  const { data: details, error: detailsError } = await supabase.auth.oauth.getAuthorizationDetails(id)
  if (detailsError || !details) {
    log.error('getAuthorizationDetails failed', detailsError)
    back(id, 'failed')
  }
  // Fail closed: approving first and only refusing the final redirect would still leave a consent
  // granted to an unknown client, so a missing or unknown redirect_uri blocks the decision itself.
  const redirectUri = 'redirect_uri' in details ? details.redirect_uri : undefined
  if (decision === 'approve' && (typeof redirectUri !== 'string' || !isAllowedRedirectUrl(redirectUri))) back(id, 'client')

  const { data, error } =
    decision === 'approve'
      ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true })
  if (error || !data?.redirect_url) {
    log.error(`${decision}Authorization failed`, error)
    back(id, 'failed')
  }
  // Defence in depth: never send an authorization code (or an error) to a host we do not know.
  if (!isAllowedRedirectUrl(data.redirect_url)) back(id, 'client')
  redirect(data.redirect_url)
}

export async function approveConsent(formData: FormData) {
  await decide(formData, 'approve')
}

export async function denyConsent(formData: FormData) {
  await decide(formData, 'deny')
}

/**
 * Second step for a client the owner already approved: Supabase answers with only a redirect_url. The
 * page never follows it on GET (zero-click linking), so this explicit POST does, after the same checks.
 * The URL comes from a fresh server-side fetch for this signed-in user, never from the form.
 */
export async function continueConsent(formData: FormData) {
  const parsed = idSchema.safeParse(formData.get('authorization_id'))
  if (!parsed.success) redirect('/oauth/consent?error=invalid')
  const id = parsed.data
  const log = apiLogger('OAUTH_CONSENT')

  const { user } = await getAuthUser()
  if (!user) redirect(`/auth/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${id}`)}`)
  if (roleFromClaims(user) === 'member') back(id, 'member')
  const { gym } = await getGymCore(user.id)
  if (!gym) back(id, 'no_gym')

  const supabase = await createClient()
  const { data: details, error: detailsError } = await supabase.auth.oauth.getAuthorizationDetails(id)
  if (detailsError || !details) {
    log.error('getAuthorizationDetails failed', detailsError)
    back(id, 'failed')
  }
  // Not (or no longer) an already-consented request: show the normal consent screen instead.
  if (!('redirect_url' in details)) redirect(`/oauth/consent?authorization_id=${encodeURIComponent(id)}`)
  if (!isAllowedRedirectUrl(details.redirect_url)) back(id, 'client')
  redirect(details.redirect_url)
}
