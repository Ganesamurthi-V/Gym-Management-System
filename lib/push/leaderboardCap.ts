/**
 * Cap for 'leaderboard_event' pushes (someone passed you, you reached the top 3). Separate from the five
 * scheduled pushes in cap.ts on purpose: these fire from real check-ins, so they get their own small budget
 * and must not use up the scheduled counter. The rules are pure; only the claim touches Redis.
 */
export const LEADERBOARD_EVENT_LIMITS = {
  perDay: 2,
  /** IST hours (inclusive start, exclusive end). Wider than the scheduled window: gyms open early. */
  startHour: 5,
  endHour: 22,
} as const

const IST_MS = 5.5 * 3600_000

export function inLeaderboardEventWindow(now: Date): boolean {
  const h = new Date(now.getTime() + IST_MS).getUTCHours()
  return h >= LEADERBOARD_EVENT_LIMITS.startHour && h < LEADERBOARD_EVENT_LIMITS.endHour
}

/** True while a member has not used up the day's budget (`sentToday` counts pushes already claimed). */
export function leaderboardEventHasRoom(sentToday: number): boolean {
  return sentToday < LEADERBOARD_EVENT_LIMITS.perDay
}

export const leaderboardEventKey = (memberId: string, now: Date) =>
  `push:lbev:d:${new Date(now.getTime() + IST_MS).toISOString().slice(0, 10).replace(/-/g, '')}:${memberId}`

const redisConfigured = () => !!process.env.UPSTASH_REDIS_REST_URL && !!process.env.UPSTASH_REDIS_REST_TOKEN

/**
 * Takes one of the member's daily slots (INCR, so two concurrent sends cannot both take the last one).
 * Fails closed: without Redis, or on an error, no slot is granted and nothing is sent.
 */
export async function claimLeaderboardEventSlot(memberId: string, now = new Date()): Promise<boolean> {
  if (!redisConfigured()) return false
  try {
    const { redis } = await import('@/lib/redis')
    const key = leaderboardEventKey(memberId, now)
    const used = await redis.incr(key)
    if (used === 1) await redis.expire(key, 2 * 86400)
    if (leaderboardEventHasRoom(used - 1)) return true
    await redis.decr(key)
    return false
  } catch {
    return false
  }
}

/** Gives a claimed slot back when nothing reached the phone. Never throws. */
export async function releaseLeaderboardEventSlot(memberId: string, now = new Date()): Promise<void> {
  if (!redisConfigured()) return
  try {
    const { redis } = await import('@/lib/redis')
    await redis.decr(leaderboardEventKey(memberId, now))
  } catch { /* the key expires on its own */ }
}
