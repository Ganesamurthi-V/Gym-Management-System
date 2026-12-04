import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { checkRateLimit } from '@/lib/rateLimit'
import { logger } from '@/lib/logger'
import { passesCsrfCheck, apiError, apiSuccess } from '@/lib/api/withAuth'
import { getMemberAccessState } from '@/lib/member/member-data'
import { isRazorpayConfigured } from '@/lib/razorpay/config'
import { razorpayVerifySchema } from '@/lib/razorpay/validate'
import { fetchOrderPayments } from '@/lib/razorpay/api'
import { confirmRazorpayPayment } from '@/lib/razorpay/confirm'
import { getGymAccessToken, supabaseTokenStore, RazorpayNotConnectedError } from '@/lib/razorpay/tokens'
import type { OnlinePaymentKind, RazorpayAttemptStatus, RazorpayVerifyResponse } from '@/types/razorpay'

export const dynamic = 'force-dynamic'

type AttemptRow = {
  id: string
  gym_id: string
  kind: OnlinePaymentKind
  status: RazorpayAttemptStatus
  razorpay_order_id: string | null
  end_date: string | null
  collected: number | null
}

const ATTEMPT_COLUMNS = 'id, gym_id, kind, status, razorpay_order_id, end_date, collected'

function fromRow(a: AttemptRow): RazorpayVerifyResponse {
  if (a.status === 'applied') {
    return {
      status: 'applied',
      kind: a.kind,
      ...(a.kind === 'renewal' && a.end_date ? { endDate: a.end_date } : {}),
      ...(a.kind === 'due' && a.collected !== null ? { collected: a.collected } : {}),
    }
  }
  if (a.status === 'needs_review') return { status: 'needs_review', kind: a.kind }
  return { status: 'pending', kind: a.kind }
}

/**
 * POST /api/member/payments/razorpay/verify   body: { attemptId }
 *
 * Called when Checkout closes or the member returns from a UPI app. Never trusts a payment id or
 * signature from the client: the attempt is read through RLS (only the member's own), and the server
 * asks Razorpay for that order's payments with the gym's token, then confirms them itself.
 * 'pending' means no captured payment yet; the client may call again.
 */
export async function POST(req: NextRequest) {
  if (!passesCsrfCheck(req)) return apiError(403, 'FORBIDDEN', 'Forbidden')
  // Global switch only, not the pilot list: a payment made while a gym was in the pilot must still verify.
  if (!isRazorpayConfigured()) return apiError(404, 'NOT_CONNECTED', 'Not found')

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return apiError(401, 'FORBIDDEN', 'Unauthorized')

  const { allowed } = await checkRateLimit(user.id, 'POST /api/member/payments/razorpay/verify', 30)
  if (!allowed) return apiError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.')

  const access = await getMemberAccessState()
  if (access.state !== 'ok') return apiError(403, 'FORBIDDEN', 'Forbidden')

  let body: unknown
  try { body = await req.json() } catch { body = null }
  const parsed = razorpayVerifySchema.safeParse(body)
  if (!parsed.success) return apiError(400, 'NOT_FOUND', 'Invalid payment reference.')

  const read = () => supabase
    .from('razorpay_payment_attempts')
    .select(ATTEMPT_COLUMNS)
    .eq('id', parsed.data.attemptId)
    .eq('member_id', access.data.member.id)
    .maybeSingle()

  const { data: attempt, error } = await read()
  if (error) {
    logger.error('razorpay_verify_read_failed', { error: error.message })
    return apiError(500, 'SERVER_ERROR', 'Could not check the payment. Please try again.')
  }
  if (!attempt) return apiError(404, 'NOT_FOUND', 'Payment not found.')
  const row = attempt as AttemptRow
  if (row.status === 'applied' || row.status === 'needs_review' || !row.razorpay_order_id) {
    return apiSuccess(fromRow(row))
  }

  // gym_id comes from the attempt row RLS returned for this member, never from the request.
  const admin = createAdminClient()
  try {
    const token = await getGymAccessToken(row.gym_id, { store: supabaseTokenStore(admin) })
    const payments = await fetchOrderPayments(token.accessToken, row.razorpay_order_id)
    for (const p of payments) {
      if (p.status !== 'captured' && p.status !== 'authorized' && p.status !== 'refunded') continue
      await confirmRazorpayPayment(admin, p, token.accountId, token.accessToken)
    }
  } catch (err) {
    // Disconnected meanwhile, or Razorpay unreachable: the webhook or the daily reconcile applies it.
    if (!(err instanceof RazorpayNotConnectedError)) {
      logger.error('razorpay_verify_check_failed', {
        attemptId: row.id, error: err instanceof Error ? err.message : String(err),
      })
    }
    return apiSuccess({ status: 'pending', kind: row.kind } satisfies RazorpayVerifyResponse)
  }

  const { data: after, error: afterError } = await read()
  if (afterError || !after) {
    logger.error('razorpay_verify_reread_failed', { error: afterError?.message })
    return apiError(500, 'SERVER_ERROR', 'Could not check the payment. Please try again.')
  }
  return apiSuccess(fromRow(after as AttemptRow))
}
