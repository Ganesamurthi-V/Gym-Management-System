import { NextRequest, NextResponse } from 'next/server'
import { Redis } from '@upstash/redis'
import { getAuthUser, getGymCore } from '@/lib/dal'
import { assertGymWritable } from '@/lib/subscriptionGuard'
import { checkRateLimit } from '@/lib/rateLimit'
import { apiLogger } from '@/lib/logger'
import { isRazorpayEnabledForGym, razorpayRedirectUri } from '@/lib/razorpay/config'
import { buildAuthorizeUrl } from '@/lib/razorpay/oauth'
import { randomState } from '@/lib/razorpay/crypto'

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
})

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const
const STATE_TTL_SECONDS = 600
const RAZORPAY_STATE_COOKIE = 'gf_razorpay_state'

function toAccount(req: NextRequest, query: string) {
  return NextResponse.redirect(new URL(`/owner/account/integrations?${query}`, req.nextUrl.origin), { headers: NO_STORE })
}

/**
 * GET /api/owner/razorpay/connect — a plain link from the Integrations page, not a fetch.
 *
 * Starts Razorpay OAuth for the signed-in owner's gym. `state` is bound to the browser by an
 * httpOnly cookie and to this owner and gym by Redis (10 min, single use), the same pattern as
 * /api/auth/google/start. Razorpay has no PKCE; the client secret stays on the server.
 */
export async function GET(req: NextRequest) {
  const log = apiLogger('owner/razorpay/connect')
  try {
    const { user } = await getAuthUser()
    if (!user) return NextResponse.redirect(new URL('/auth/login', req.nextUrl.origin), { headers: NO_STORE })

    const { gym } = await getGymCore(user.id)
    // A lapsed or banned gym cannot start new payments, so it cannot connect either.
    if (!gym || assertGymWritable(gym) !== null || !isRazorpayEnabledForGym(gym.id)) {
      return toAccount(req, 'razorpay=error&reason=not_available')
    }

    const { allowed } = await checkRateLimit(user.id, 'GET /api/owner/razorpay/connect', 10)
    if (!allowed) return toAccount(req, 'razorpay=error&reason=rate_limited')

    const state = randomState()
    await redis.set(`razorpay-oauth:${state}`, { userId: user.id, gymId: gym.id }, { ex: STATE_TTL_SECONDS })

    const res = NextResponse.redirect(
      buildAuthorizeUrl({ state, redirectUri: razorpayRedirectUri(req.nextUrl.origin) }),
      { headers: NO_STORE },
    )
    res.cookies.set(RAZORPAY_STATE_COOKIE, state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax', // must accompany the top-level redirect back from Razorpay
      path: '/api/owner/razorpay',
      maxAge: STATE_TTL_SECONDS,
    })
    return res
  } catch (err) {
    log.error('razorpay connect failed', err)
    return toAccount(req, 'razorpay=error&reason=not_available')
  }
}
