'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, AlertCircle, Loader2, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { disconnectRazorpay } from '@/app/owner/account/razorpay-actions'
import type { RazorpayStatus } from '@/types/razorpay'

// Codes the OAuth callback puts in `?razorpay=error&reason=`, in words an owner understands.
const REASON_COPY: Record<string, string> = {
  denied: 'You cancelled the connection on Razorpay. Nothing was changed.',
  state: 'The connection link expired. Please try again.',
  in_use: 'This Razorpay account is already connected to another gym on GymFlow.',
  exchange: 'Razorpay did not finish the connection. Please try again in a minute.',
  not_available: 'Online payments are not available for your gym yet.',
  rate_limited: 'Too many tries. Please wait a few minutes and try again.',
}

type Banner = { ok: boolean; text: string } | null

const buttonBase =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:opacity-60'

/**
 * Owner card for "Connect with Razorpay". Renders straight from the server `status` prop (no local copy),
 * so router.refresh() after a disconnect is enough to show the new state.
 */
export default function RazorpayConnect({ status }: { status: RazorpayStatus }) {
  const router = useRouter()
  const [banner, setBanner] = useState<Banner>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The connect link leaves for Razorpay; block a second tap while the browser gets there.
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (!leaving) return
    // Back button (page restored from cache) or a stopped navigation: make the link usable again.
    const reset = () => setLeaving(false)
    const timer = setTimeout(reset, 10_000)
    window.addEventListener('pageshow', reset)
    return () => { clearTimeout(timer); window.removeEventListener('pageshow', reset) }
  }, [leaving])

  // Read the callback result once, then drop it from the URL so a reload does not show it again.
  // window.location (not useSearchParams) because replaceState would otherwise clear the banner immediately.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const result = params.get('razorpay')
    if (!result) return
    if (result === 'connected') {
      setBanner({ ok: true, text: 'Razorpay is connected. Members can now pay online.' })
    } else if (result === 'error') {
      const reason = params.get('reason') ?? ''
      setBanner({ ok: false, text: REASON_COPY[reason] ?? 'Could not connect Razorpay. Please try again.' })
    }
    params.delete('razorpay')
    params.delete('reason')
    const qs = params.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`)
  }, [])

  async function disconnect() {
    setBusy(true)
    setError(null)
    try {
      const res = await disconnectRazorpay()
      if (!res.ok) {
        setError(res.error ?? 'Could not disconnect. Please try again.')
        return
      }
      setConfirming(false)
      setBanner({ ok: true, text: 'Razorpay disconnected. Members can still pay by UPI and upload proof.' })
      router.refresh()
    } catch {
      setError('Could not disconnect. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const connectLink = (label: string, icon: React.ReactNode) => (
    // A plain link, not fetch: the route redirects the browser to Razorpay's consent page.
    <a
      href="/api/owner/razorpay/connect"
      aria-busy={leaving}
      onClick={(e) => { if (leaving) e.preventDefault(); else setLeaving(true) }}
      className={cn(buttonBase, 'w-full bg-brand-500 text-white hover:bg-brand-600 sm:w-auto', leaving && 'opacity-60')}
    >
      {leaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : icon}
      {leaving ? 'Opening Razorpay…' : label}
    </a>
  )

  return (
    <div className="space-y-3">
      {banner && (
        <p
          role="status"
          className={cn(
            'flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium',
            banner.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700',
          )}
        >
          {banner.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          <span>{banner.text}</span>
        </p>
      )}

      {status.status === 'active' ? (
        <div className="space-y-3 rounded-xl border border-surface-border bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Connected
            </span>
            {status.mode && (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                  status.mode === 'live' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700',
                )}
              >
                {status.mode === 'live' ? 'Live' : 'Test mode'}
              </span>
            )}
          </div>
          {status.accountId && (
            <p className="text-xs text-slate-500">
              Account <span className="break-all font-mono font-medium text-slate-700">{status.accountId}</span>
            </p>
          )}

          {confirming ? (
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3">
              <p className="text-sm font-medium text-red-700">
                Disconnect Razorpay? Members will only be able to pay by UPI and upload proof.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={disconnect} disabled={busy} aria-busy={busy} className={cn(buttonBase, 'bg-red-500 text-white hover:bg-red-600')}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Yes, disconnect
                </button>
                <button
                  type="button"
                  onClick={() => { setConfirming(false); setError(null) }}
                  disabled={busy}
                  className={cn(buttonBase, 'border border-surface-border bg-surface-card text-slate-700 hover:bg-surface-secondary')}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className={cn(buttonBase, 'border border-surface-border bg-surface-card text-red-600 hover:bg-surface-secondary')}
            >
              Disconnect
            </button>
          )}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </div>
      ) : status.status === 'reauth_required' || status.status === 'revoked' ? (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="flex items-start gap-2 text-sm font-medium text-amber-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {status.status === 'revoked'
              ? 'Access to your Razorpay account was removed. Members cannot pay online until you reconnect.'
              : 'Razorpay needs you to sign in again. Members cannot pay online until you reconnect.'}
          </p>
          {connectLink('Reconnect Razorpay', <RefreshCw className="h-4 w-4" aria-hidden="true" />)}
        </div>
      ) : (
        // The logo is Razorpay blue; the filter turns it white so it shows on the blue button.
        connectLink('Connect with Razorpay', <img src="/logos/razorpay.svg" alt="" className="h-4 w-4 brightness-0 invert" />)
      )}

      <p className="text-xs text-slate-500">
        Money goes straight to your own Razorpay account. Razorpay charges its fee to your gym. Paid renewals and dues
        are recorded automatically. Members can still pay by UPI and upload proof.
      </p>
    </div>
  )
}
