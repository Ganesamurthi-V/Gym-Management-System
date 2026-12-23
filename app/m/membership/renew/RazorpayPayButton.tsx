'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Clock, AlertCircle, Loader2, CreditCard, XCircle } from 'lucide-react'
import { api, GymFlowAPIError } from '@/lib/api/client'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import { focusRing as focus } from './UpiPayPanel'
import { ONLINE_ATTEMPT_KEY, clearOnlineAttempt, loadOnlineAttempt, saveDraft } from './paymentDraft'

type OrderData = {
  attemptId: string
  orderId: string
  key: string
  amountPaise: number
  currency: 'INR'
  name: string
  description: string
  prefill: { name?: string; contact?: string; email?: string }
}

type VerifyData = {
  status: 'applied' | 'pending' | 'needs_review'
  kind: 'renewal' | 'due'
  endDate?: string
  collected?: number
}

type RazorpayInstance = { open(): void; close(): void }

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance
  }
}

export type RazorpayPayTarget = { kind: 'renewal'; planKey: string } | { kind: 'due'; amount: number }

/** What the success screen shows: the server's verdict plus the Razorpay order, for the member's reference. */
export type PaymentReceipt = {
  status: 'applied' | 'needs_review'
  kind: 'renewal' | 'due'
  endDate?: string
  collected?: number
  /** Razorpay order id, the reference a gym can find in its Razorpay dashboard. Null if the page was reloaded mid-payment by an older version. */
  orderId: string | null
  /** When the member saw the payment confirmed (ISO). */
  confirmedAt: string
}

type Props = RazorpayPayTarget & {
  label: string
  /** Called once the payment is applied or sent to the gym for review, with the message and the receipt. */
  onDone?: (message: string, receipt: PaymentReceipt) => void
}

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js'
const VERIFY_RETRIES = 3
const VERIFY_GAP_MS = 2000

const ERROR_COPY: Record<string, string> = {
  NOT_CONNECTED: 'Online payment is not available right now. Refresh the page to pay by UPI instead.',
  INVALID_PLAN: 'This plan is no longer available. Refresh the page and pick again.',
  NO_PLANS: 'Your gym has no plans to renew right now.',
  NOTHING_DUE: 'You have no pending dues.',
  INVALID_AMOUNT: 'Please enter a valid amount.',
  ALREADY_PENDING: 'You already have a payment waiting for your gym to confirm.',
  RATE_LIMITED: 'Too many tries. Please wait a minute and try again.',
  PAYMENT_STARTING: 'Your payment is already starting. Please wait a moment.',
  ALREADY_PAID: 'This payment is already done. Refresh the page to see it.',
  IDEMPOTENCY_MISMATCH: 'The payment details changed. Please tap Pay again.',
  FORBIDDEN: 'You cannot make this payment from this account.',
  GATEWAY_ERROR: 'Razorpay is not responding. Please try again in a minute.',
}

function errorText(err: unknown): string {
  // UNKNOWN is a reply with no message of ours in it ("HTTP 502"); do not show that to a member.
  if (err instanceof GymFlowAPIError && err.code !== 'UNKNOWN') return ERROR_COPY[err.code] ?? err.message
  return 'Something went wrong. Please try again.'
}

// Loaded only when a member taps Pay, so pages without online payments never fetch it. One shared promise:
// a second tap while it loads waits on the same script tag instead of adding another.
let checkoutScript: Promise<void> | null = null
function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve()
  checkoutScript ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = CHECKOUT_SRC
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      checkoutScript = null
      s.remove()
      reject(new Error('checkout_load_failed'))
    }
    document.body.appendChild(s)
  })
  return checkoutScript
}

type AttemptRef = { attemptId: string; orderId: string | null }

function readAttempt(kind: string): AttemptRef | null {
  const v = loadOnlineAttempt()
  return v && v.kind === kind ? { attemptId: v.attemptId, orderId: v.orderId } : null
}
function clearAttempt() {
  clearOnlineAttempt()
}

/** A UUID v4. crypto.randomUUID is missing on older phone browsers (iOS before 15.4). */
function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

type Phase = 'idle' | 'starting' | 'checkout' | 'verifying' | 'applied' | 'review' | 'pending' | 'cancelled' | 'error'

/**
 * How a check behaves:
 *   - 'loud': Checkout reported success. Spinner, a few retries while UPI settles, then a clear result.
 *   - 'quiet': back from a UPI app while Checkout is still open. One silent pass; Checkout decides next.
 *   - 'dismissed': the member closed Checkout. "Payment cancelled" is already shown; one silent call in
 *     case the money went through anyway, then the attempt is forgotten so nothing checks again by itself.
 */
type VerifyMode = 'loud' | 'quiet' | 'dismissed'

/**
 * "Pay online" through Razorpay Checkout in modal mode (never redirect / callback_url: the member stays on our
 * page, and the server, not this component, decides whether the payment counts). The server finds the payment
 * from the attempt id alone, so nothing Checkout hands back is trusted or sent.
 */
export default function RazorpayPayButton({ label, onDone, ...target }: Props) {
  const router = useRouter()
  const [phase, setPhase] = useState<Phase>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const verifying = useRef(false)
  const modalOpen = useRef(false)
  // A ref so an inline onDone from the parent does not re-run the visibility effect (and re-verify) every render.
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  const kind = target.kind
  const planKey = target.kind === 'renewal' ? target.planKey : null
  const dueAmount = target.kind === 'due' ? target.amount : null

  // One idempotency key per checkout: every retry of the same payment (double tap, network resend,
  // Checkout closed and reopened) sends it again, so the server returns the same order and the member
  // can never pay twice for it. A different plan or amount, or a finished payment, gets a new key.
  const checkout = `${kind}:${planKey ?? dueAmount}`
  const idem = useRef<{ checkout: string; key: string } | null>(null)
  const idempotencyKey = () => {
    if (idem.current?.checkout !== checkout) idem.current = { checkout, key: newIdempotencyKey() }
    return idem.current.key
  }

  const verify = useCallback(async ({ attemptId, orderId }: AttemptRef, mode: VerifyMode) => {
    if (verifying.current) return
    verifying.current = true
    if (mode === 'loud') setPhase('verifying')
    // Only a reported success is worth waiting for: a UPI payment can take a few seconds to be captured.
    const retries = mode === 'loud' ? VERIFY_RETRIES : 0
    try {
      let res: VerifyData | null = null
      for (let i = 0; i <= retries; i++) {
        const out = await api.post<{ success: true; data: VerifyData }>('/api/member/payments/razorpay/verify', { attemptId })
        res = out.data
        if (res.status !== 'pending' || i === retries) break
        await new Promise((r) => setTimeout(r, VERIFY_GAP_MS))
      }
      if (!res) return
      if (res.status === 'pending') {
        // Checkout is still open (member came back from a UPI app mid-payment): its handler will verify again.
        if (mode === 'quiet') return
        // Cancelled and nothing was paid: keep the "Payment cancelled" note, stop checking.
        if (mode === 'dismissed') {
          clearAttempt()
          return
        }
        clearAttempt()
        setPhase('pending')
        setMessage('We have not received the payment yet. If money left your account, it will be confirmed automatically soon.')
        return
      }
      clearAttempt()
      const text =
        res.status === 'needs_review'
          ? 'Payment received; your gym will confirm it.'
          : res.kind === 'renewal'
            ? res.endDate
              ? `Payment received. Your membership now runs until ${formatDate(res.endDate)}.`
              : 'Payment received. Your membership is renewed.'
            : `Payment received. ${formatCurrency(res.collected ?? 0)} paid towards your dues.`
      idem.current = null
      setPhase(res.status === 'needs_review' ? 'review' : 'applied')
      setMessage(text)
      router.refresh()
      onDoneRef.current?.(text, {
        status: res.status,
        kind: res.kind,
        endDate: res.endDate,
        collected: res.collected,
        orderId,
        confirmedAt: new Date().toISOString(),
      })
    } catch (err) {
      // After a cancel, never keep checking: a real late payment still lands through the webhook or the
      // daily reconcile. Otherwise a network drop keeps the attempt so the next return checks it again.
      if (mode === 'dismissed' || !(err instanceof GymFlowAPIError && err.code === 'NETWORK_ERROR')) clearAttempt()
      if (mode !== 'loud') return
      setPhase('error')
      setMessage(errorText(err))
    } finally {
      verifying.current = false
    }
  }, [router])

  // Back from a UPI app (or the page was reloaded while away): check the stored attempt.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') return
      const ref = readAttempt(kind)
      // Checkout still open: a silent pass. Closed (the page was reloaded while away): a full check.
      if (ref) void verify(ref, modalOpen.current ? 'quiet' : 'loud')
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [kind, verify])

  async function pay() {
    setPhase('starting')
    setMessage(null)
    try {
      const [, out] = await Promise.all([
        loadCheckout(),
        api.post<{ success: true; data: OrderData }>(
          '/api/member/payments/razorpay/order',
          kind === 'renewal'
            ? { kind, plan_key: planKey, idempotency_key: idempotencyKey() }
            : { kind, amount: dueAmount, idempotency_key: idempotencyKey() },
        ),
      ])
      const order = out.data
      const ref: AttemptRef = { attemptId: order.attemptId, orderId: order.orderId }
      saveDraft(ONLINE_ATTEMPT_KEY, { ...ref, kind })
      if (!window.Razorpay) throw new Error('checkout_load_failed')
      const rzp = new window.Razorpay({
        key: order.key,
        order_id: order.orderId,
        amount: order.amountPaise,
        currency: order.currency,
        name: order.name,
        description: order.description,
        prefill: order.prefill,
        // Brand blue (brand-500) for Razorpay's header and buttons. No backdrop_color: Razorpay paints it as a
        // solid fill that hides the page; its default see-through backdrop keeps the checkout page visible.
        theme: { color: '#2563EB' },
        handler: () => {
          modalOpen.current = false
          void verify(ref, 'loud')
        },
        modal: {
          ondismiss: () => {
            modalOpen.current = false
            // Closed without finishing: say so at once (no spinner), then one silent check in case the
            // money went through anyway, which would switch this to the success screen.
            setPhase('cancelled')
            setMessage('Payment cancelled. Tap Pay to try again.')
            // Forget it first, so coming back to the app cannot start another check.
            const stored = readAttempt(kind)
            clearAttempt()
            if (stored) void verify(ref, 'dismissed')
          },
        },
      })
      modalOpen.current = true
      setPhase('checkout')
      rzp.open()
    } catch (err) {
      // The server refused this key for good (already paid, or the details changed): the next tap starts
      // a new checkout. Every other failure keeps the key, so a retry cannot create a second order.
      if (err instanceof GymFlowAPIError && (err.code === 'ALREADY_PAID' || err.code === 'IDEMPOTENCY_MISMATCH')) {
        idem.current = null
      }
      setPhase('error')
      setMessage(
        err instanceof Error && err.message === 'checkout_load_failed'
          ? 'Could not open Razorpay. Check your connection and try again.'
          : errorText(err),
      )
    }
  }

  const busy = phase === 'starting' || phase === 'checkout' || phase === 'verifying'
  const finished = phase === 'applied' || phase === 'review'

  return (
    <div className="space-y-3">
      {!finished && (
        <button
          type="button"
          onClick={pay}
          disabled={busy}
          aria-busy={busy}
          className={cn(
            'flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-brand-500 px-5 text-base font-bold text-white disabled:opacity-60',
            focus,
          )}
        >
          {busy ? <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" /> : <CreditCard aria-hidden="true" className="h-5 w-5" />}
          {phase === 'verifying' ? 'Checking payment...' : label}
        </button>
      )}

      {message && (
        <p
          role={phase === 'error' ? 'alert' : 'status'}
          className={cn(
            'flex items-start gap-2 rounded-2xl border font-medium',
            phase === 'cancelled' ? 'px-3 py-2 text-xs' : 'p-3 text-sm',
            phase === 'applied' && 'border-emerald-200 bg-emerald-50 text-emerald-700',
            (phase === 'review' || phase === 'pending' || phase === 'cancelled') && 'border-amber-200 bg-amber-50 text-amber-700',
            phase === 'error' && 'border-red-200 bg-red-50 text-red-700',
          )}
        >
          {phase === 'applied' ? (
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          ) : phase === 'error' ? (
            <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          ) : phase === 'cancelled' ? (
            <XCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
          ) : (
            <Clock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{message}</span>
        </p>
      )}
    </div>
  )
}
