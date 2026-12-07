import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { logger } from '@/lib/logger'
import { getRazorpayWebhookSecret, isRazorpayConfigured } from '@/lib/razorpay/config'
import { verifyWebhookSignature } from '@/lib/razorpay/crypto'
import { confirmRazorpayPayment } from '@/lib/razorpay/confirm'
import type { RazorpayPayment } from '@/lib/razorpay/api'

export const dynamic = 'force-dynamic'

type Entity<T> = { entity?: T }
type WebhookBody = {
  event?: string
  account_id?: string
  payload?: {
    payment?: Entity<RazorpayPayment>
    refund?: Entity<{ payment_id?: string; amount?: number }>
    dispute?: Entity<{ payment_id?: string }>
  }
}

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const
const ok = () => NextResponse.json({ ok: true }, { headers: NO_STORE })

/**
 * POST /api/webhooks/razorpay — application-level webhook for every connected gym.
 *
 * Trust comes only from the HMAC (X-Razorpay-Signature over the raw body with the webhook secret),
 * checked in constant time before the body is parsed. Razorpay retries non-2xx answers and does not
 * guarantee order, so every handler is idempotent in Postgres (apply_razorpay_payment locks the
 * attempt; refunds take the max, disputes OR) and a transient failure returns 500 to get a retry.
 * Redis is not used for dedupe: it fails open, and money must not depend on it.
 */
export async function POST(req: NextRequest) {
  if (!isRazorpayConfigured()) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })

  const raw = await req.text()
  if (!verifyWebhookSignature(raw, req.headers.get('x-razorpay-signature'), getRazorpayWebhookSecret())) {
    logger.warn('razorpay_webhook_bad_signature')
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401, headers: NO_STORE })
  }

  let body: WebhookBody
  try {
    body = JSON.parse(raw) as WebhookBody
  } catch {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400, headers: NO_STORE })
  }

  const event = body.event ?? ''
  const accountId = typeof body.account_id === 'string' ? body.account_id : null
  const log = logger.child({ component: 'razorpay_webhook', event, eventId: req.headers.get('x-razorpay-event-id') })
  const payment = body.payload?.payment?.entity
  const admin = createAdminClient()

  try {
    if (event === 'payment.captured' || event === 'payment.authorized' || event === 'order.paid') {
      // Without the account id the apply step would see a mismatch and park a good payment in
      // needs_review, where verify and reconcile no longer touch it. Leave it to them instead: they
      // fetch the payment with the gym's own token, so they know the account.
      if (!accountId) {
        log.warn('razorpay_webhook_no_account_id')
        return ok()
      }
      if (payment?.id && payment.order_id) {
        const res = await confirmRazorpayPayment(admin, payment, accountId, undefined, { deferEffects: true })
        log.info('razorpay_webhook_payment', { result: res.result })
      }
      return ok()
    }

    if (event === 'refund.created' || event === 'refund.processed') {
      const refund = body.payload?.refund?.entity
      const paymentId = payment?.id ?? refund?.payment_id
      if (!paymentId) return ok()
      // amount_refunded on the payment is cumulative; the refund's own amount is a lower bound.
      const refunded = Number(payment?.amount_refunded ?? refund?.amount ?? 0)
      const { data: found, error } = await admin.rpc('record_razorpay_adjustment', {
        p_payment_id: paymentId, p_refunded_paise: refunded, p_disputed: false,
      })
      if (error) throw new Error(`record_razorpay_adjustment failed: ${error.message}`)
      // Refund seen before the payment was ever applied (webhooks are unordered): apply now, so the
      // attempt records it; a full refund lands as needs_review instead of a membership. Not without
      // the account id, for the same reason as above; verify and reconcile see the refund instead.
      if (found !== true && accountId && payment?.id && payment.order_id) {
        const res = await confirmRazorpayPayment(admin, payment, accountId, undefined, { deferEffects: true })
        log.info('razorpay_webhook_refund_before_apply', { result: res.result })
      }
      return ok()
    }

    if (event.startsWith('payment.dispute.')) {
      const paymentId = body.payload?.dispute?.entity?.payment_id ?? payment?.id
      if (!paymentId) return ok()
      const { error } = await admin.rpc('record_razorpay_adjustment', {
        p_payment_id: paymentId, p_refunded_paise: 0, p_disputed: true,
      })
      if (error) throw new Error(`record_razorpay_adjustment failed: ${error.message}`)
      return ok()
    }

    if (event === 'account.app.authorization_revoked') {
      if (!accountId) return ok()
      // The gym took our access away in its Razorpay dashboard: forget the tokens, stop new orders.
      const { error } = await admin
        .from('gym_razorpay_accounts')
        .update({
          status: 'revoked', access_token_enc: null, refresh_token_enc: null,
          refresh_lease_until: null, updated_at: new Date().toISOString(),
        })
        .eq('razorpay_account_id', accountId)
        .neq('status', 'revoked')
      if (error) throw new Error(`revoke update failed: ${error.message}`)
      log.info('razorpay_webhook_revoked')
      return ok()
    }

    return ok()
  } catch (err) {
    log.error('razorpay_webhook_failed', { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: 'Temporary failure' }, { status: 500, headers: NO_STORE })
  }
}
