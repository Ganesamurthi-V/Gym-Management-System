import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { getRedisClient } from '@/lib/redis'

/**
 * Double-submit guard for money writes. Owners on slow 4G tap twice; the second
 * request carries the same `Idempotency-Key` header (one UUID per form
 * submission), and an atomic `SET NX EX` lets only the first one through.
 *
 * Missing header: allowed (old clients keep working). Redis not configured:
 * skipped, logged once. The key is scoped by the server-resolved gym id and
 * route so a client cannot collide with, or probe, another tenant's keys.
 */
const TTL_SECONDS = 600
/** Once the outcome is certain it can be remembered longer: a phone may be without signal for hours. */
const DONE_TTL_SECONDS = 86_400
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

let warnedNoRedis = false

/** 425: the client must keep this key, see `outcomeKnown`. */
const cannotTell = () =>
  fail(425, 'STILL_SAVING', 'We cannot tell yet if this was saved. Wait a minute, check the list, then try again.')

/** Requests whose key is settled by `settlesIdempotencyKey`, and the Redis key each one claimed. */
const tracked = new WeakMap<Request, string | null>()

/**
 * Wrap a route that claims a key. A key claimed before the write says nothing about the write itself: if it
 * then failed and the reply was lost, the retry was told "already saved" for a payment that does not exist.
 * So the key reads `pending` until the route answers, then `done`, or is dropped when nothing was saved.
 * If the function is killed half way it stays `pending`, and the retry is asked to check instead.
 *
 * Not for a route that can fail after saving part of the work (import): its retry must stay refused.
 */
export function settlesIdempotencyKey<R extends NextRequest, A extends unknown[], T extends Response>(
  handler: (req: R, ...rest: A) => Promise<T>,
) {
  return async (req: R, ...rest: A): Promise<T> => {
    tracked.set(req, null)
    let saved = false
    try {
      const res = await handler(req, ...rest)
      saved = res.ok
      return res
    } finally {
      const claimed = tracked.get(req)
      if (claimed) {
        try {
          const redis = getRedisClient()
          if (saved) await redis?.set(claimed, 'done', { ex: DONE_TTL_SECONDS })
          else await redis?.del(claimed)
        } catch (err) {
          // The key stays `pending`, which refuses the retry: safer than recording money twice.
          console.error('[idempotency] could not settle the key:', err)
        }
      }
    }
  }
}

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ success: false, error: { code, message } }, { status })
}

/**
 * Returns a response to send back (duplicate / bad key), or null to proceed.
 *
 * With the `Idempotency-Check` header the same request only asks what became of the try with this key, and never
 * proceeds. If that try has not reached us the key is taken, so it cannot be saved afterwards either.
 */
export async function claimIdempotencyKey(
  req: NextRequest,
  gymId: string,
  route: string,
): Promise<NextResponse | null> {
  const key = req.headers.get('idempotency-key')
  const checking = req.headers.has('idempotency-check')
  if (!key && !checking) return null
  if (!key || !UUID_RE.test(key)) {
    return fail(400, 'INVALID_IDEMPOTENCY_KEY', 'Invalid request key. Please reload and try again.')
  }

  const redis = getRedisClient()
  if (!redis) {
    if (!warnedNoRedis) {
      warnedNoRedis = true
      console.warn('[idempotency] Redis not configured; duplicate-submit protection disabled')
    }
    return checking ? cannotTell() : null
  }

  try {
    const redisKey = `idem:${gymId}:${route}:${key.toLowerCase()}`
    const settles = tracked.has(req)
    const claimed = await redis.set(redisKey, checking ? 'cancelled' : settles ? 'pending' : 'done', {
      nx: true,
      ex: TTL_SECONDS,
    })
    const state = claimed === null ? await redis.get(redisKey) : null
    if (checking && (claimed !== null || state === 'cancelled')) {
      return fail(410, 'NOT_SAVED', 'The connection dropped and this was not saved. Please try again.')
    }
    if (claimed !== null) {
      if (settles) tracked.set(req, redisKey)
    } else if (state === 'pending' || state === null) {
      // null: the first try failed and dropped its key just now.
      return cannotTell()
    } else if (state === 'cancelled') {
      return fail(409, 'CANCELLED_REQUEST', 'This was not saved. Please try again.')
    } else {
      return fail(409, 'DUPLICATE_REQUEST', 'This was already saved.')
    }
  } catch (err) {
    if (checking) return cannotTell()
    // Redis outage must not block recording a payment; the guard is best-effort.
    console.error('[idempotency] Redis error, proceeding without guard:', err)
  }
  return null
}
