import { z } from 'zod'

/**
 * Request bodies of the member Razorpay routes. Kept out of the route files (Next allows only HTTP
 * handlers there) so they are unit tested. Never a price: renewals send the plan key, dues the whole
 * rupee amount, and the database re-checks both.
 */
export const razorpayOrderSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('renewal'), plan_key: z.string().regex(/^\d{1,3}$/) }),
  z.object({ kind: z.literal('due'), amount: z.number().int().min(1).max(10_000_000) }),
])

export const razorpayVerifySchema = z.object({ attemptId: z.string().uuid() })
