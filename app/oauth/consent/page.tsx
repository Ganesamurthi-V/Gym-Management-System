import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getAuthUser, getGymCore } from '@/lib/dal'
import { roleFromClaims } from '@/lib/auth/roles'
import { isAllowedRedirectUrl, redirectHost } from '@/lib/mcp/consent'
import { ConsentButtons, ContinueButton } from './ConsentButtons'
import { Account, Heading, Permissions, Refusal, Shell, partnerFor } from './ConsentCard'

export const metadata: Metadata = { title: 'Connect to GymFlow', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

const ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/

const ERRORS: Record<string, string> = {
  failed: 'That did not work. The request may have expired. Start the connection again from the AI app.',
  client: 'This app is not on the list of apps GymFlow can connect to.',
  member: 'Member accounts cannot connect to the AI connector.',
  no_gym: 'No gym is linked to this account.',
  invalid: 'This connection link is not valid.',
}

export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ authorization_id?: string; error?: string }>
}) {
  const { authorization_id: id, error } = await searchParams
  if (!id || !ID_PATTERN.test(id)) return <Refusal message={ERRORS.invalid} />

  const { user } = await getAuthUser()
  if (!user) redirect(`/auth/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${id}`)}`)
  if (roleFromClaims(user) === 'member') return <Refusal message={ERRORS.member} />

  const { gym } = await getGymCore(user.id)
  if (!gym) return <Refusal message={ERRORS.no_gym} />

  const supabase = await createClient()
  const { data: details, error: detailsError } = await supabase.auth.oauth.getAuthorizationDetails(id)
  if (detailsError || !details) return <Refusal message={ERRORS.failed} />

  const who = user.email || user.phone || null

  // Already consented earlier: Supabase returns the redirect straight away. Never follow it on a GET:
  // an attacker can start a flow from their own AI account and send the owner the link, and a silent
  // redirect would hand the attacker a code. The owner has to click, and the action re-validates.
  if ('redirect_url' in details) {
    if (!isAllowedRedirectUrl(details.redirect_url)) return <Refusal message={ERRORS.client} />
    const host = redirectHost(details.redirect_url)
    return (
      <Shell partner={partnerFor(host)}>
        <Heading title="Continue connecting to GymFlow">
          {host ? `${host} is already approved to access ` : 'This app is already approved to access '}
          <span className="font-semibold">{gym.name}</span>.
        </Heading>
        <Account who={who} />
        {error && ERRORS[error] && (
          <p className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{ERRORS[error]}</p>
        )}
        <div className="mt-6">
          <ContinueButton authorizationId={id} />
        </div>
      </Shell>
    )
  }

  const host = redirectHost(details.redirect_uri)
  if (!isAllowedRedirectUrl(details.redirect_uri)) {
    return <Refusal message={`${ERRORS.client}${host ? ` (${host})` : ''}`} />
  }

  // Not fatal if unreadable: approval is still safe, the connector just stays refused until switched on.
  const { data: flag } = await supabase.from('gyms').select('ai_connector_enabled').eq('id', gym.id).single()
  const connectorOn = flag?.ai_connector_enabled === true

  return (
    <Shell partner={partnerFor(host)}>
      <Heading title={`Connect ${details.client.name} to GymFlow`}>
        {details.client.name} ({host}) wants to access <span className="font-semibold">{gym.name}</span>.
      </Heading>

      <Permissions />

      <Account who={who} />

      {!connectorOn && (
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          The AI connector is switched off for your gym. You can approve now, then turn it on in GymFlow under Integrations
          before it will work.
        </p>
      )}
      {error && ERRORS[error] && (
        <p className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{ERRORS[error]}</p>
      )}

      <div className="mt-6">
        <ConsentButtons authorizationId={id} />
      </div>
    </Shell>
  )
}
