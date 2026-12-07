import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getAuthUser, getGymCore } from '@/lib/dal'
import { roleFromClaims } from '@/lib/auth/roles'
import { isAllowedRedirectUrl, redirectHost } from '@/lib/mcp/consent'
import { ConsentButtons, ContinueButton } from './ConsentButtons'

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

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-surface-border bg-surface-card p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/favicon-192.png" alt="" width={36} height={36} className="rounded-full" />
          <span className="text-base font-bold text-slate-900">GymFlow</span>
        </div>
        {children}
      </div>
    </main>
  )
}

/** Shown on every consent screen: the signed-in account, and the warning against links someone else sent. */
function Account({ who }: { who: string | null }) {
  return (
    <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
      {who && (
        <p className="mb-1">
          Signed in as <span className="font-semibold">{who}</span>
        </p>
      )}
      <p>
        Only continue if you started this yourself, just now, from your own Claude or ChatGPT app. If someone sent
        you this link, close this page.
      </p>
    </div>
  )
}

function Refusal({ message }: { message: string }) {
  return (
    <Shell>
      <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
        <ShieldAlert className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-600" aria-hidden />
        <p className="text-sm text-red-800">{message}</p>
      </div>
    </Shell>
  )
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
      <Shell>
        <h1 className="text-xl font-bold text-slate-900">Continue connecting to GymFlow</h1>
        <p className="mt-1 text-sm text-slate-600">
          {host ? `${host} is already approved to access ` : 'This app is already approved to access '}
          <span className="font-semibold">{gym.name}</span>.
        </p>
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
    <Shell>
      <h1 className="text-xl font-bold text-slate-900">Connect {details.client.name} to GymFlow</h1>
      <p className="mt-1 text-sm text-slate-600">
        {details.client.name} ({host}) wants to access <span className="font-semibold">{gym.name}</span>.
      </p>

      <div className="mt-5 rounded-xl border border-surface-border bg-surface-secondary p-4">
        <div className="mb-2 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden />
          <p className="text-sm font-semibold text-slate-900">What it can do</p>
        </div>
        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
          <li>Read your members, renewals, dues, attendance and reports.</li>
          <li>
            Prepare actions such as WhatsApp payment reminders, check-ins and marking dues paid. These happen only
            after you confirm in the chat.
          </li>
        </ul>
        <p className="mt-3 text-xs text-slate-600">You can disconnect it at any time.</p>
      </div>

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
