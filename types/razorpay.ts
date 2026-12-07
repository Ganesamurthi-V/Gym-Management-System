/**
 * Connect with Razorpay: each gym connects its own Razorpay account (OAuth); members pay renewals and
 * dues through Razorpay Checkout and a verified payment applies automatically. Money settles to the
 * gym. See supabase/migrations/20261203100000_razorpay_member_payments.sql.
 */

export type RazorpayConnectionStatus = 'not_connected' | 'active' | 'reauth_required' | 'revoked'

/** What the owner's account page shows. `available` false means: hide the whole Razorpay card. */
export type RazorpayStatus = {
  available: boolean
  status: RazorpayConnectionStatus
  accountId: string | null
  mode: 'test' | 'live' | null
}

/** Reasons in `?razorpay=error&reason=` after the OAuth callback. */
export type RazorpayConnectErrorReason = 'denied' | 'state' | 'in_use' | 'exchange' | 'not_available' | 'rate_limited'

export type OnlinePaymentKind = 'renewal' | 'due'

export type RazorpayAttemptStatus = 'draft' | 'created' | 'applied' | 'needs_review' | 'expired'

export type RazorpayReviewReason =
  | 'excess'
  | 'second_payment'
  | 'mismatch'
  | 'refunded_before_apply'
  | 'repeat_payment'

/** A razorpay_payment_attempts row as the owner list reads it (RLS, user session). */
export interface RazorpayPaymentAttemptRow {
  id: string
  gym_id: string
  member_id: string
  kind: OnlinePaymentKind
  plan_name: string
  /** Whole rupees. */
  amount: number
  method: string | null
  status: RazorpayAttemptStatus
  review_reason: RazorpayReviewReason | null
  excess_amount: number
  refunded_paise: number
  disputed: boolean
  created_at: string
  applied_at: string | null
}

/** POST /api/member/payments/razorpay/order: `data` on success. */
export interface RazorpayOrderResponse {
  attemptId: string
  orderId: string
  /** The gym's Razorpay public token, used as the Checkout `key`. */
  key: string
  amountPaise: number
  currency: 'INR'
  name: string
  description: string
  prefill: { name?: string; contact?: string; email?: string }
}

/** POST /api/member/payments/razorpay/verify: `data` on success. 'pending' = no captured payment yet. */
export interface RazorpayVerifyResponse {
  status: 'applied' | 'pending' | 'needs_review'
  kind: OnlinePaymentKind
  /** YYYY-MM-DD, renewals only. */
  endDate?: string
  /** Rupees collected, dues only. */
  collected?: number
}

export type RazorpayOrderErrorCode =
  | 'NOT_CONNECTED'
  | 'INVALID_PLAN'
  | 'NO_PLANS'
  | 'NOTHING_DUE'
  | 'INVALID_AMOUNT'
  | 'ALREADY_PENDING'
  | 'RATE_LIMITED'
  | 'FORBIDDEN'
  | 'GATEWAY_ERROR'

/** What apply_razorpay_payment() returns. Only 'applied' runs side effects. */
export type RazorpayApplyResult =
  | {
      result: 'applied'
      attemptId: string
      gymId: string
      memberId: string
      kind: OnlinePaymentKind
      planName: string
      duration: string | null
      membershipId: string | null
      duePaymentId: string | null
      startDate: string | null
      endDate: string | null
      previousEndDate: string | null
      collected: number
      excess: number
      reviewReason: RazorpayReviewReason | null
      manualPending: boolean
    }
  | { result: 'already_applied' | 'second_payment'; attemptId: string; kind: OnlinePaymentKind; endDate: string | null; collected: number | null }
  | { result: 'needs_review'; attemptId: string; kind: OnlinePaymentKind }
  | { result: 'unknown_order' }
