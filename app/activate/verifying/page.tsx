'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { AlertTriangle, ArrowRight, CheckCircle2, Loader2, MailCheck, MailWarning, RefreshCw } from 'lucide-react'
import { signOutViaApi } from '@/lib/auth/client-auth'
import { loadActivation, clearActivation } from '@/lib/member/activation-store'
import { emailFromAccessToken } from '@/lib/auth/link-session'

type State = 'processing' | 'confirm' | 'success' | 'consumed' | 'error'

/** Supabase OTP types this page will redeem from the fragment. */
type RedeemType = 'magiclink' | 'email'

/** Drops the fragment from the address bar once it is no longer needed. */
function clearFragment() {
  if (window.history.replaceState) {
    window.history.replaceState(null, '', window.location.pathname)
  }
}

/**
 * /activate/verifying
 *
 * Landing page for the emailed verification link.
 *
 * Supabase's implicit flow returns tokens in the URL *fragment*, which servers
 * cannot read, so /api/activate/callback forwards here and this component reads
 * `window.location.hash`.
 *
 * ── TWO LINK SHAPES ARRIVE HERE ────────────────────────────────────────────
 *
 * 1. `#token_hash=…&type=magiclink`  — current emails.
 *    The email now links straight to this page and keeps the one-time token in
 *    the fragment. A fragment is never transmitted in an HTTP request, so a mail
 *    scanner or link previewer that fetches the URL consumes nothing. Crucially
 *    this page must NOT redeem it on load either, or a scanner that executes
 *    JavaScript would burn it just the same — so the token is held and submitted
 *    to /api/activate/redeem only after a real tap. Same guarantee the owner
 *    flow gets in app/auth/setup-password/page.tsx.
 *
 * 2. `#access_token=…&refresh_token=…` — links already in inboxes.
 *    The previous template used `{{ .ConfirmationURL }}`, so Supabase's
 *    /auth/v1/verify redeemed the token itself and 303'd to
 *    /api/activate/callback with a session in the fragment; that route forwards
 *    here. This branch is kept so those emails keep working, and is why
 *    /api/activate/callback still exists.
 *    It waits for a tap too, and first shows which account the link is for:
 *    anyone can send a link holding their own tokens, and setting the session
 *    on load would silently sign the visitor into the sender's account.
 *
 * `otp_expired` remains handled for both. Shape 2 was single-use-on-any-GET,
 * which is what produced the reported "link expired after 5-10 seconds"; the
 * member gets a one-tap resend rather than a dead end.
 */
export default function VerifyingPage() {
  const [state, setState] = useState<State>('processing')
  const [detail, setDetail] = useState('')
  const [resending, setResending] = useState(false)
  const [resendMsg, setResendMsg] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const [canResend, setCanResend] = useState(false)

  // Held, deliberately unredeemed, until the member taps the button.
  const [pendingToken, setPendingToken] = useState<{ tokenHash: string; type: RedeemType } | null>(null)
  const [pendingSession, setPendingSession] = useState<{ accessToken: string; refreshToken: string; email: string } | null>(null)
  const [redeeming, setRedeeming] = useState(false)
  const [redeemError, setRedeemError] = useState('')
  const redeemInFlight = useRef(false)

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  /** Ask the server whether this member is already activated. */
  const confirmActivated = useCallback(async (token: string, memberId: string) => {
    try {
      const res = await fetch('/api/activate/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, memberId }),
      })
      const json = await res.json()
      return json?.activated === true
    } catch {
      return false
    }
  }, [])

  /**
   * Redeems the held fragment token. Only ever called from an explicit tap —
   * see the note at the top of this file about why it must not run on mount.
   */
  const redeemPendingToken = useCallback(async () => {
    if (!pendingToken || redeemInFlight.current) return

    redeemInFlight.current = true
    setRedeeming(true)
    setRedeemError('')

    try {
      const res = await fetch('/api/activate/redeem', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ token_hash: pendingToken.tokenHash, type: pendingToken.type }),
      })
      const json = await res.json().catch(() => null)

      if (!res.ok || !json?.success) {
        const stash = loadActivation()

        // The member may be re-opening an email after activation already
        // completed. Confirm before reporting a failure.
        if (stash && (await confirmActivated(stash.token, stash.memberId))) {
          clearActivation()
          clearFragment()
          setPendingToken(null)
          setState('success')
          return
        }

        // 401 is terminal for this token: expired or already used.
        if (res.status === 401) {
          clearFragment()
          setPendingToken(null)
          setDetail(json?.code ?? 'token_expired')
          setCanResend(Boolean(stash))
          setState('consumed')
          return
        }

        // Rate limited or a server hiccup. Keep the fragment so the same link
        // can be retried instead of forcing another email.
        setRedeemError(json?.error ?? 'We could not verify your link right now. Please try again.')
        return
      }

      // The session now lives in HttpOnly cookies. Finish the member-row writes.
      // Identity comes from the session cookie the redeem call just set.
      const finalizeRes = await fetch('/api/activate/finalize', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      })
      const finalizeJson = await finalizeRes.json().catch(() => null)

      if (!finalizeRes.ok || !finalizeJson?.success) {
        // Session exists but the DB write failed. Say so rather than claiming
        // success, or the member lands in a portal that still thinks they are
        // not activated.
        clearFragment()
        setPendingToken(null)
        setDetail(finalizeJson?.error ?? 'finalize_failed')
        setCanResend(Boolean(loadActivation()))
        setState('error')
        return
      }

      clearActivation()
      clearFragment()
      setPendingToken(null)
      setState('success')
      setTimeout(() => { window.location.href = '/activate/success' }, 1200)
    } catch {
      setRedeemError('Check your internet connection and try again.')
    } finally {
      redeemInFlight.current = false
      setRedeeming(false)
    }
  }, [pendingToken, confirmActivated])

  /** The older link shape: establish the session, then finalise. Only from a tap. */
  const confirmPendingSession = useCallback(async () => {
    if (!pendingSession || redeemInFlight.current) return

    redeemInFlight.current = true
    setRedeeming(true)
    setRedeemError('')

    try {
      // Hand the fragment tokens to our own server, which establishes the
      // session as HttpOnly cookies. This replaced a browser-side
      // `supabase.auth.setSession(...)`: the tokens are validated by Supabase
      // server-side, and the resulting session is no longer readable by page
      // JavaScript.
      const sessionRes = await fetch('/api/auth/set-session', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          access_token: pendingSession.accessToken,
          refresh_token: pendingSession.refreshToken,
        }),
      })
      const sessionJson = await sessionRes.json().catch(() => null)

      if (!sessionRes.ok || !sessionJson?.userId) {
        if (sessionRes.status === 401) clearFragment()
        setState('error')
        setDetail(sessionJson?.error ?? 'session_failed')
        setCanResend(Boolean(loadActivation()))
        return
      }

      // The address shown was read from an unverified token (an expired one is
      // renewed from the refresh token alone), so hold the server to it.
      if (sessionJson.email !== pendingSession.email) {
        await signOutViaApi('local')
        clearFragment()
        setState('error')
        setDetail('invalid_token')
        setCanResend(Boolean(loadActivation()))
        return
      }

      // Identity comes from the session cookie set-session just wrote.
      const res = await fetch('/api/activate/finalize', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      })
      const json = await res.json()

      if (!res.ok || !json.success) {
        // The session exists but the DB write failed. Surface it rather than
        // claiming success — the member would otherwise hit a portal that
        // still thinks they are not activated.
        setState('error')
        setDetail(json?.error ?? 'finalize_failed')
        setCanResend(Boolean(loadActivation()))
        return
      }

      clearActivation()
      clearFragment()
      setState('success')
      setTimeout(() => { window.location.href = '/activate/success' }, 1200)
    } catch (err) {
      console.error('[activate/verifying]', err)
      setRedeemError('Check your internet connection and try again.')
    } finally {
      redeemInFlight.current = false
      setRedeeming(false)
    }
  }, [pendingSession])

  useEffect(() => {
    let cancelled = false

    async function run() {
      const hash = window.location.hash ?? ''
      const hashParams = new URLSearchParams(hash.replace(/^#/, ''))
      const queryParams = new URLSearchParams(window.location.search)

      const hashError = hashParams.get('error_code') ?? hashParams.get('error')
      const queryError = queryParams.get('failed')
      const accessToken = hashParams.get('access_token')
      const refreshToken = hashParams.get('refresh_token')

      const stash = loadActivation()

      // ── Link was already consumed, or otherwise rejected ──────────────────
      if (!accessToken && (hashError || queryError)) {
        const reason = hashError ?? queryError ?? ''

        // A scanner may have burned the link AFTER a real activation completed,
        // so confirm before showing a failure.
        if (stash && (await confirmActivated(stash.token, stash.memberId))) {
          if (cancelled) return
          clearActivation()
          setState('success')
          return
        }

        if (cancelled) return
        const expired = /otp_expired|expired|access_denied/i.test(reason)
        setState(expired ? 'consumed' : 'error')
        setDetail(reason)
        setCanResend(Boolean(stash))
        return
      }

      // ── Current emails: a token_hash held in the fragment ─────────────────
      // Checked before the access_token branch because these links carry no
      // access_token and would otherwise fall through to `no_tokens`. Nothing is
      // redeemed here — that waits for a tap.
      const tokenHash = hashParams.get('token_hash')
      if (tokenHash) {
        const validToken =
          tokenHash.length >= 16 && tokenHash.length <= 1024 && !/\s/.test(tokenHash)

        if (!validToken) {
          if (cancelled) return
          setState('error')
          setDetail('invalid_token')
          setCanResend(Boolean(stash))
          return
        }

        if (cancelled) return
        const rawType = hashParams.get('type')
        setPendingToken({ tokenHash, type: rawType === 'email' ? 'email' : 'magiclink' })
        setCanResend(Boolean(stash))
        setState('confirm')
        return
      }

      // ── No tokens and no error — nothing to process ───────────────────────
      if (!accessToken || !refreshToken) {
        if (stash && (await confirmActivated(stash.token, stash.memberId))) {
          if (cancelled) return
          clearActivation()
          setState('success')
          return
        }
        if (cancelled) return
        setState('error')
        setDetail('no_tokens')
        setCanResend(Boolean(stash))
        return
      }

      // ── Older links: a session in the fragment ────────────────────────────
      // Nothing is sent here either — that waits for a tap.
      const email = emailFromAccessToken(accessToken)
      if (cancelled) return
      if (!email) {
        clearFragment()
        setState('error')
        setDetail('invalid_token')
        setCanResend(Boolean(stash))
        return
      }

      setPendingSession({ accessToken, refreshToken, email })
      setCanResend(Boolean(stash))
      setState('confirm')
    }

    void run()
    return () => { cancelled = true }
  }, [confirmActivated])

  async function handleResend() {
    const stash = loadActivation()
    if (!stash) return

    setResending(true)
    setResendMsg('')
    try {
      const res = await fetch('/api/activate/resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: stash.token }),
      })
      const json = await res.json()

      if (json?.alreadyActivated) {
        clearActivation()
        setState('success')
        return
      }

      if (!res.ok || !json.success) {
        setResendMsg(json?.error ?? 'Could not resend. Please try again.')
        if (json?.retryAfterSeconds) setCooldown(Number(json.retryAfterSeconds))
        return
      }

      setResendMsg(`A new link was sent to ${json.email ?? stash.email}. Open it from this device if you can.`)
      setCooldown(60)
    } catch {
      setResendMsg('Network error. Please try again.')
    } finally {
      setResending(false)
    }
  }

  if (state === 'processing') {
    return (
      <main className="flex min-h-dvh items-center justify-center px-4">
        <div className="flex flex-col items-center gap-4">
          <Image src="/favicon-192.png" alt="GymFlow" width={48} height={48} className="rounded-full shadow-md" />
          <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
          <p className="text-sm font-medium text-slate-600">Completing activation…</p>
        </div>
      </main>
    )
  }

  // Scanner-safe gate: the token is in hand but stays unredeemed until tapped.
  if (state === 'confirm') {
    return (
      <main className="flex min-h-dvh items-center justify-center px-4 py-10">
        <div className="w-full max-w-md text-center">
          <div className="mb-6 flex flex-col items-center">
            <Image src="/favicon-192.png" alt="GymFlow" width={48} height={48} className="mb-4 rounded-full shadow-md" />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-surface p-6 shadow-sm">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-brand-50">
              <MailCheck className="h-8 w-8 text-brand-500" />
            </div>

            <h1 className="text-xl font-bold text-slate-900">Confirm your email</h1>

            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Tap below to verify your email address and finish activating your
              GymFlow account.
            </p>

            {pendingSession && (
              <p className="mt-3 break-words text-sm leading-relaxed text-slate-600">
                This link signs you in as <strong className="text-slate-900">{pendingSession.email}</strong>.
                If that is not your email address, close this page.
              </p>
            )}

            {redeemError && (
              <p className="mt-4 rounded-xl border border-red-100 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-600" role="alert">
                {redeemError}
              </p>
            )}

            <button
              type="button"
              onClick={pendingSession ? confirmPendingSession : redeemPendingToken}
              disabled={redeeming}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-6 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {redeeming
                ? <><Loader2 className="h-4 w-4 animate-spin" /> Verifying…</>
                : <>Verify my email <ArrowRight className="h-4 w-4" /></>}
            </button>

            <Link
              href="/auth/login?role=member"
              className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 underline hover:text-slate-700"
            >
              Already activated? Go to login
            </Link>
          </div>
        </div>
      </main>
    )
  }

  if (state === 'success') {
    return (
      <main className="flex min-h-dvh items-center justify-center px-4">
        <div className="flex flex-col items-center gap-4">
          <Image src="/favicon-192.png" alt="GymFlow" width={48} height={48} className="rounded-full shadow-md" />
          <div className="flex items-center gap-2 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" />
            <span className="text-sm font-semibold">Account activated! Redirecting…</span>
          </div>
        </div>
      </main>
    )
  }

  const consumed = state === 'consumed'

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md text-center">
        <div className="mb-6 flex flex-col items-center">
          <Image src="/favicon-192.png" alt="GymFlow" width={48} height={48} className="mb-4 rounded-full shadow-md" />
        </div>

        <div className={`rounded-2xl border p-6 ${consumed ? 'border-amber-200 bg-amber-50' : 'border-red-200 bg-red-50'}`}>
          <div className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full ${consumed ? 'bg-amber-100' : 'bg-red-100'}`}>
            {consumed
              ? <MailWarning className="h-8 w-8 text-amber-500" />
              : <AlertTriangle className="h-8 w-8 text-red-500" />}
          </div>

          <h1 className={`text-xl font-bold ${consumed ? 'text-amber-900' : 'text-red-900'}`}>
            {consumed ? 'This link was already opened' : 'Verification failed'}
          </h1>

          <p className={`mt-3 text-sm leading-relaxed ${consumed ? 'text-amber-800' : 'text-red-700'}`}>
            {consumed
              ? 'Verification links can only be used once, and some email apps open links automatically to preview them. That can use up the link before you tap it.'
              : 'We could not complete your activation from this link.'}
          </p>

          {canResend ? (
            <>
              <button
                type="button"
                onClick={handleResend}
                disabled={resending || cooldown > 0}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-6 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {resending
                  ? <><Loader2 className="h-4 w-4 animate-spin" /> Sending…</>
                  : cooldown > 0
                    ? `Resend available in ${cooldown}s`
                    : <><RefreshCw className="h-4 w-4" /> Send me a new link</>}
              </button>
              {resendMsg && (
                <p className="mt-3 text-xs font-medium text-slate-600" role="status">{resendMsg}</p>
              )}
            </>
          ) : (
            <p className={`mt-4 text-sm ${consumed ? 'text-amber-700' : 'text-red-600'}`}>
              Open your activation link again on this device, or ask your gym to
              re-send the invitation.
            </p>
          )}

          <Link
            href="/auth/login?role=member"
            className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 underline hover:text-slate-700"
          >
            Already activated? Go to login
          </Link>

          {/* Surfaced so a member can quote the exact reason to their gym. */}
          {detail && (
            <p className="mt-3 font-mono text-[10px] text-slate-400">ref: {detail}</p>
          )}
        </div>
      </div>
    </main>
  )
}
