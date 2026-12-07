import { ArrowLeftRight, Check, ShieldAlert } from 'lucide-react'

export type Partner = 'claude' | 'openai'

/**
 * Which AI app's logo to show. Decided by the allowlisted redirect host, never by the client's
 * self-declared name, so a registration calling itself "Claude" cannot borrow the logo.
 */
export function partnerFor(host: string | null): Partner | null {
  if (host === 'claude.ai') return 'claude'
  if (host === 'chatgpt.com') return 'openai'
  return null
}

// bg-white is literal on purpose: both partner marks need a white plate in dark mode too.
const PLATE = 'flex h-16 w-16 items-center justify-center rounded-2xl border border-surface-border bg-white shadow-sm'

export function Shell({ partner, children }: { partner?: Partner | null; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-surface-border bg-surface-card p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex items-center justify-center gap-3">
          <div className={PLATE}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/favicon-192.png" alt="GymFlow" width={48} height={48} className="rounded-full" />
          </div>
          {partner && (
            <>
              <div className="flex items-center gap-1.5 text-slate-400" aria-hidden>
                <span className="w-5 border-t-2 border-dashed border-current" />
                <ArrowLeftRight className="h-4 w-4" />
                <span className="w-5 border-t-2 border-dashed border-current" />
              </div>
              <div className={PLATE}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/logos/${partner}.svg`} alt={partner === 'claude' ? 'Claude' : 'ChatGPT'} width={34} height={34} />
              </div>
            </>
          )}
        </div>
        {children}
      </div>
    </main>
  )
}

export function Heading({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="text-center">
      <h1 className="text-xl font-bold text-slate-900">{title}</h1>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  )
}

const ABILITIES = [
  'Read your members, renewals, dues, attendance and reports.',
  'Prepare actions such as WhatsApp payment reminders, check-ins and marking dues paid. These happen only after you confirm in the chat.',
]

export function Permissions() {
  return (
    <div className="mt-6 border-y border-surface-border py-5">
      <p className="text-sm font-semibold text-slate-900">What it can do</p>
      <ul className="mt-3 space-y-3">
        {ABILITIES.map(text => (
          <li key={text} className="flex gap-3 text-sm text-slate-700">
            <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" aria-hidden />
            <span>{text}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-slate-600">You can disconnect it at any time.</p>
    </div>
  )
}

/** Shown on every consent screen: the signed-in account, and the warning against links someone else sent. */
export function Account({ who }: { who: string | null }) {
  return (
    <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
      {who && (
        <p className="mb-1">
          Signed in as <span className="break-all font-semibold">{who}</span>
        </p>
      )}
      <p>
        Only continue if you started this yourself, just now, from your own Claude or ChatGPT app. If someone sent
        you this link, close this page.
      </p>
    </div>
  )
}

export function Refusal({ message }: { message: string }) {
  return (
    <Shell>
      <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
        <ShieldAlert className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-600" aria-hidden />
        <p className="text-sm text-red-800">{message}</p>
      </div>
    </Shell>
  )
}
