import { NextRequest } from 'next/server'
import { Receiver } from '@upstash/qstash'
import { timingSafeSecretEqual } from '@/lib/monitoring/health'
import { apiError, apiSuccess } from '@/lib/api/withAuth'
import { logger } from '@/lib/logger'
import { isPushConfigured } from '@/lib/push/config'
import { runPushSlot } from '@/lib/push/daily'
import { inSlotWindow, isPushSlot } from '@/lib/push/rules'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

async function isAuthorized(req: NextRequest, rawBody: string): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET
  const headerSecret = req.headers.get('x-cron-secret') ?? ''
  if (cronSecret && timingSafeSecretEqual(headerSecret, cronSecret)) return true

  const signature = req.headers.get('upstash-signature')
  const currentKey = process.env.QSTASH_CURRENT_SIGNING_KEY
  const nextKey = process.env.QSTASH_NEXT_SIGNING_KEY
  if (signature && currentKey && nextKey) {
    try {
      await new Receiver({ currentSigningKey: currentKey, nextSigningKey: nextKey }).verify({ signature, body: rawBody })
      return true
    } catch {
      return false
    }
  }
  return false
}

/**
 * POST /api/cron/push/{morning|body|goal|leaderboard|evening}  (five QStash schedules, see lib/push/README.md).
 * Sends the slot's push to every subscribed member with an active membership, only within 90 minutes of its
 * IST time. All slots are off unless PUSH_EVENING_ENABLED=true (the name predates the other four).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slot: string }> }) {
  const rawBody = await req.text().catch(() => '')
  if (!(await isAuthorized(req, rawBody))) return apiError(401, 'FORBIDDEN', 'Unauthorized')
  const { slot } = await params
  if (!isPushSlot(slot)) return apiError(404, 'NOT_FOUND', 'Unknown push slot')
  if (process.env.PUSH_EVENING_ENABLED !== 'true' || !isPushConfigured()) return apiSuccess({ skipped: true })

  const now = new Date()
  if (!inSlotWindow(slot, now)) return apiSuccess({ skipped: true, reason: 'outside_window' })

  try {
    return apiSuccess(await runPushSlot(slot, now))
  } catch (err) {
    logger.error('push_slot_failed', { slot, error: err instanceof Error ? err.message : String(err) })
    return apiError(500, 'SERVER_ERROR', 'Internal error')
  }
}
