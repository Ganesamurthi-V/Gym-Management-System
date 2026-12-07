import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { after } from 'next/server'
import { logger } from '@/lib/logger'
import { runAfterApproval } from '@/lib/renewal/afterApproval'
import type { RazorpayApplyResult } from '@/types/razorpay'
import { capturePayment, fetchPayment, RazorpayApiError, type RazorpayPayment } from './api'
import { getGymAccessToken, supabaseTokenStore } from './tokens'

export type ConfirmResult = RazorpayApplyResult | { result: 'not_captured' }

const log = logger.child({ component: 'razorpay_confirm' })
const effectsLog = {
  error: (message: string, err?: unknown) =>
    log.error(message, { error: err instanceof Error ? err.message : String(err) }),
}

/**
 * Turns a Razorpay payment the caller already trusts (a webhook with a valid HMAC, or a payment our
 * server fetched from Razorpay with the gym's token) into a membership or due payment.
 *
 *   - 'authorized' (auto-capture off or delayed): captured here, but only when the attempt is still
 *     open and amount, currency and account match. Anything else is left uncaptured, so Razorpay
 *     voids and refunds it by itself instead of the gym being charged for nothing.
 *   - 'captured' / 'refunded': handed to apply_razorpay_payment, which decides under a row lock.
 *   - Side effects (WhatsApp, push, cache) run only when that call returns 'applied', which happens
 *     once per order however many webhooks, verifies and reconciles race for it.
 *
 * `admin` must be the service-role client. `accountId` is the Razorpay account the payment belongs to
 * (webhook account_id, or the account whose token fetched it). `deferEffects` (the webhook) runs the
 * side effects after the response: Razorpay waits only 5 s for a 2xx, and a WhatsApp send plus a push
 * publish can take longer, which would turn every applied payment into retries.
 */
export async function confirmRazorpayPayment(
  admin: SupabaseClient,
  payment: RazorpayPayment,
  accountId: string | null,
  accessToken?: string,
  { deferEffects = false }: { deferEffects?: boolean } = {},
): Promise<ConfirmResult> {
  if (!payment.order_id) return { result: 'unknown_order' }
  let p = payment

  if (p.status === 'authorized') {
    const { data: attempt, error } = await admin
      .from('razorpay_payment_attempts')
      .select('id, gym_id, status, amount_paise, razorpay_account_id')
      .eq('razorpay_order_id', p.order_id)
      .maybeSingle()
    if (error) throw new Error(`Attempt lookup failed: ${error.message}`)
    if (!attempt) return { result: 'unknown_order' }
    const capturable =
      (attempt.status === 'created' || attempt.status === 'expired') &&
      Number(attempt.amount_paise) === p.amount &&
      (p.currency ?? '').toUpperCase() === 'INR' &&
      accountId === attempt.razorpay_account_id
    if (!capturable) return { result: 'not_captured' }

    const token = accessToken ?? (await getGymAccessToken(attempt.gym_id, { store: supabaseTokenStore(admin) })).accessToken
    try {
      p = await capturePayment(token, p.id, p.amount)
    } catch (err) {
      // Already captured (auto-capture won the race) answers 400: read the payment as it is now.
      if (!(err instanceof RazorpayApiError) || err.status !== 400) throw err
      p = await fetchPayment(token, p.id)
    }
  }

  if (p.status !== 'captured' && p.status !== 'refunded') return { result: 'not_captured' }

  const { data, error } = await admin.rpc('apply_razorpay_payment', {
    p_order_id: p.order_id,
    p_payment_id: p.id,
    p_account_id: accountId,
    p_amount_paise: p.amount,
    p_currency: p.currency,
    p_method: p.method,
    p_refunded_paise: p.amount_refunded ?? 0,
  })
  if (error || !data) throw new Error(`apply_razorpay_payment failed: ${error?.message ?? 'no result'}`)
  const result = data as RazorpayApplyResult

  if (result.result === 'applied') {
    log.info('razorpay_payment_applied', {
      attemptId: result.attemptId, gymId: result.gymId, kind: result.kind, reviewReason: result.reviewReason,
    })
    if (deferEffects) after(() => runEffects(admin, result))
    else await runEffects(admin, result)
  } else if (result.result === 'needs_review' || result.result === 'second_payment') {
    log.warn('razorpay_payment_needs_review', { attemptId: result.attemptId, result: result.result })
  }
  return result
}

async function runEffects(admin: SupabaseClient, r: Extract<RazorpayApplyResult, { result: 'applied' }>) {
  try {
    const { data: gym, error } = await admin.from('gyms').select('name').eq('id', r.gymId).maybeSingle()
    if (error) log.warn('razorpay_effects_gym_read_failed', { gymId: r.gymId, error: error.message })
    const common = {
      db: admin, gymId: r.gymId, gymName: gym?.name ?? '', memberId: r.memberId,
      pushRef: `rzp-${r.attemptId}-approved`, log: effectsLog,
    }
    if (r.kind === 'renewal' && r.endDate && r.duration) {
      // A custom-length plan is shown by the owner's own name ("Half yearly"), not the word "custom".
      const plan = r.duration === 'custom' ? r.planName : r.duration
      await runAfterApproval({ ...common, kind: 'renewal', plan, endDate: r.endDate, previousEndDate: r.previousEndDate })
    } else {
      await runAfterApproval({ ...common, kind: 'due' })
    }
  } catch (err) {
    // The payment is applied; a failed message must never turn into a webhook retry.
    effectsLog.error('Razorpay after-approval effects failed', err)
  }
}
