import { Ratelimit } from '@upstash/ratelimit'
import { Redis } from '@upstash/redis'

/**
 * Server-side rate limiter using Upstash Redis.
 */

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
})

export const ROUTE_LIMITS = {
  DEFAULT: 30,
} as const

const limiters = {
  [ROUTE_LIMITS.DEFAULT]: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(ROUTE_LIMITS.DEFAULT, '1 m') }),
}

export async function checkRateLimit(userId: string, route: string, rpm: number): Promise<{ allowed: boolean; resetAt: number }> {
  // Use pre-configured limiter if it matches standard rpm, else default to a new one
  const limiter = limiters[rpm as keyof typeof limiters] || new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(rpm, '1 m') })
  const identifier = `${userId}:${route}`
  const { success, reset } = await limiter.limit(identifier)
  return { allowed: success, resetAt: reset }
}
