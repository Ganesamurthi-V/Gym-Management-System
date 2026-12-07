import { z } from 'zod'

/**
 * Request bodies of the member Razorpay routes. Kept out of the route files (Next allows only HTTP
 * handlers there) so they are unit tested. Never a price: renewals send the plan key, dues the whole
 * rupee amount, and the database re-checks both.
 *
 * `idempotency_key`: one UUID per checkout, repeated on every retry of it, so a resend returns the same
 * order instead of a second payable one. Optional only so a member app still cached from before the
 * key existed keeps working (the database then falls back to reusing the open order by content).
 */
const idempotencyKey = z.string().uuid().optional()
export const razorpayOrderSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('renewal'), plan_key: z.string().regex(/^\d{1,3}$/), idempotency_key: idempotencyKey }),
  z.object({ kind: z.literal('due'), amount: z.number().int().min(1).max(10_000_000), idempotency_key: idempotencyKey }),
])

export const razorpayVerifySchema = z.object({ attemptId: z.string().uuid() })
