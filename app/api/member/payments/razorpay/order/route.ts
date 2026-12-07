import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { checkRateLimit } from '@/lib/rateLimit'
import { logger } from '@/lib/logger'
import { passesCsrfCheck, apiError, apiSuccess } from '@/lib/api/withAuth'
import { getMemberAccessState } from '@/lib/member/member-data'
import { isRazorpayEnabledForGym } from '@/lib/razorpay/config'
import { razorpayOrderSchema } from '@/lib/razorpay/validate'
import { createOrder } from '@/lib/razorpay/api'
import { getGymAccessToken, supabaseTokenStore, RazorpayNotConnectedError } from '@/lib/razorpay/tokens'
import type { RazorpayOrderResponse } from '@/types/razorpay'

export const dynamic = 'force-dynamic'

/** Messages raised by begin_member_online_payment, mapped to the contract's error codes. */
const RPC_ERRORS: Record<string, { status: number; code: string; message: string }> = {
  NOT_CONNECTED: { status: 409, code: 'NOT_CONNECTED', message: 'Online payment is not available for your gym right now.' },
  ALREADY_PENDING: { status: 409, code: 'ALREADY_PENDING', message: 'You already have a payment waiting for review.' },
  PAYMENT_STARTING: { status: 409, code: 'PAYMENT_STARTING', message: 'Your payment is already starting. Please wait a moment.' },
  ALREADY_PAID: { status: 409, code: 'ALREADY_PAID', message: 'This payment is already done.' },
  IDEMPOTENCY_MISMATCH: { status: 409, code: 'IDEMPOTENCY_MISMATCH', message: 'The payment details changed. Please tap Pay again.' },
  INVALID_PLAN: { status: 400, code: 'INVALID_PLAN', message: 'That plan is not available. Please choose again.' },
  NO_PLANS: { status: 409, code: 'NO_PLANS', message: 'Your gym has not set up any plans yet.' },
  NOTHING_DUE: { status: 409, code: 'NOTHING_DUE', message: 'You have no pending dues to pay.' },
  INVALID_AMOUNT: { status: 400, code: 'INVALID_AMOUNT', message: 'Enter an amount between 1 and your pending dues.' },
  NOT_MEMBER: { status: 403, code: 'FORBIDDEN', message: 'Forbidden' },
  MEMBER_APP_BLOCKED: { status: 403, code: 'FORBIDDEN', message: 'Forbidden' },
}

type BeginResult = {
  attemptId: string
  /** Set when the database handed back this member's open order for the same thing (no new order). */
  orderId: string | null
  gymId: string
  gymName: string
  kind: 'renewal' | 'due'
  planName: string
  amountPaise: number
  memberName: string | null
  memberPhone: string | null
  memberEmail: string | null
}

/**
 * POST /api/member/payments/razorpay/order   body: { kind: 'renewal', plan_key } | { kind: 'due', amount }
 *
 * Not wrapped in withAuth: members own no gym. The member, gym, price and Razorpay account all come
 * from the database (begin_member_online_payment); only the plan key or due amount is read from the
 * client. The order is created on the gym's own account, so the money settles to the gym.
 */
export async function POST(req: NextRequest) {
  if (!passesCsrfCheck(req)) return apiError(403, 'FORBIDDEN', 'Forbidden')

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return apiError(401, 'FORBIDDEN', 'Unauthorized')

  const { allowed } = await checkRateLimit(user.id, 'POST /api/member/payments/razorpay/order', 10)
  if (!allowed) return apiError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.')

  const access = await getMemberAccessState()
  if (access.state !== 'ok') return apiError(403, 'FORBIDDEN', 'Forbidden')
  // Off for this gym (secrets unset or not in the pilot): the route does not exist for it.
  if (!isRazorpayEnabledForGym(access.data.member.gym_id)) return apiError(404, 'NOT_CONNECTED', 'Not found')

  let body: unknown
  try { body = await req.json() } catch { body = null }
  const parsed = razorpayOrderSchema.safeParse(body)
  if (!parsed.success) {
    const amountBad = parsed.error.issues.some(i => i.path[0] === 'amount')
    return amountBad
      ? apiError(400, 'INVALID_AMOUNT', RPC_ERRORS.INVALID_AMOUNT.message)
      : apiError(400, 'INVALID_PLAN', 'Choose a plan before paying.')
  }
  const input = parsed.data

  const { data, error } = await supabase.rpc('begin_member_online_payment', {
    p_kind: input.kind,
    p_plan_key: input.kind === 'renewal' ? input.plan_key : null,
    p_amount: input.kind === 'due' ? input.amount : null,
    p_idempotency_key: input.idempotency_key ?? null,
  })
  if (error || !data) {
    const known = RPC_ERRORS[error?.message ?? '']
    if (known) return apiError(known.status, known.code, known.message)
    logger.error('razorpay_order_begin_failed', { error: error?.message })
    return apiError(500, 'SERVER_ERROR', 'Could not start the payment. Please try again.')
  }
  const begin = data as BeginResult

  // Service role from here, always scoped by the gym the database resolved for this member.
  const admin = createAdminClient()
  try {
    const token = await getGymAccessToken(begin.gymId, { store: supabaseTokenStore(admin) })
    let orderId = begin.orderId
    if (!orderId) {
      const order = await createOrder(token.accessToken, {
        amountPaise: begin.amountPaise,
        receipt: begin.attemptId,
        notes: { attempt_id: begin.attemptId, gym_id: begin.gymId, kind: begin.kind },
      })
      // The order is only trusted once it is tied to the attempt; anything else is a server error.
      if (order.amount !== begin.amountPaise) throw new Error('Order amount differs from the attempt')
      const { data: attached, error: attachError } = await admin.rpc('attach_razorpay_order', {
        p_attempt_id: begin.attemptId,
        p_order_id: order.id,
      })
      if (attachError || attached !== true) throw new Error(`attach_razorpay_order failed: ${attachError?.message ?? 'not attached'}`)
      orderId = order.id
    }

    const prefill: RazorpayOrderResponse['prefill'] = {}
    if (begin.memberName) prefill.name = begin.memberName
    if (begin.memberPhone) prefill.contact = begin.memberPhone
    if (begin.memberEmail) prefill.email = begin.memberEmail

    const response: RazorpayOrderResponse = {
      attemptId: begin.attemptId,
      orderId,
      key: token.publicToken,
      amountPaise: begin.amountPaise,
      currency: 'INR',
      name: begin.gymName,
      description: begin.planName,
      prefill,
    }
    return apiSuccess(response, 201)
  } catch (err) {
    // Release the draft so the member's retry is not refused as PAYMENT_STARTING. Only a draft: once
    // an order is attached the attempt stays payable, and the webhook or reconcile settles it.
    if (!begin.orderId) {
      const { error: expireError } = await admin
        .from('razorpay_payment_attempts')
        .update({ status: 'expired', updated_at: new Date().toISOString() })
        .eq('id', begin.attemptId)
        .eq('status', 'draft')
      if (expireError) logger.warn('razorpay_order_draft_expire_failed', { attemptId: begin.attemptId, error: expireError.message })
    }
    if (err instanceof RazorpayNotConnectedError) {
      return apiError(409, 'NOT_CONNECTED', RPC_ERRORS.NOT_CONNECTED.message)
    }
    logger.error('razorpay_order_create_failed', {
      attemptId: begin.attemptId, error: err instanceof Error ? err.message : String(err),
    })
    return apiError(502, 'GATEWAY_ERROR', 'Could not reach the payment gateway. Please try again.')
  }
}
