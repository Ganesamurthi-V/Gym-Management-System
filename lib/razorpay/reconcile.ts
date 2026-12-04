import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logger } from '@/lib/logger'
import { isRazorpayConfigured } from './config'
import { fetchOrderPayments } from './api'
import { confirmRazorpayPayment } from './confirm'
import { getGymAccessToken, supabaseTokenStore, RazorpayNotConnectedError, type GymAccessToken } from './tokens'

/**
 * Missed-webhook recovery, run once a day from runDailyWhatsAppAutomation(). A payment is normally
 * applied within seconds by the webhook or the member's verify call; this catches the rare case where
 * both failed (closed tab plus a lost webhook), so the worst case is a one-day delay, never a loss.
 *
 *   - 'created' attempts older than 15 min: ask Razorpay for the order's payments and confirm any
 *     captured or authorized one (apply_razorpay_payment is idempotent, so a race with a late webhook
 *     is harmless).
 *   - unpaid orders older than 3 days and drafts older than 1 h become 'expired'. Expired rows are
 *     still accepted by apply_razorpay_payment, so a very late capture is not lost.
 */

const MIN_AGE_MS = 15 * 60 * 1000
const ORDER_EXPIRY_MS = 3 * 24 * 60 * 60 * 1000
const DRAFT_EXPIRY_MS = 60 * 60 * 1000
const BATCH = 100

export interface ReconcileStats {
  checked: number
  applied: number
  expired: number
  errors: number
}

export async function reconcileRazorpayAttempts(
  admin: SupabaseClient,
  { budgetMs = 20_000, now = new Date() }: { budgetMs?: number; now?: Date } = {},
): Promise<ReconcileStats> {
  const stats: ReconcileStats = { checked: 0, applied: 0, expired: 0, errors: 0 }
  if (!isRazorpayConfigured()) return stats
  const started = Date.now()
  const log = logger.child({ component: 'razorpay_reconcile' })

  const { data: drafts, error: draftErr } = await admin
    .from('razorpay_payment_attempts')
    .update({ status: 'expired', updated_at: now.toISOString() })
    .eq('status', 'draft')
    .lt('created_at', new Date(now.getTime() - DRAFT_EXPIRY_MS).toISOString())
    .select('id')
  if (draftErr) {
    stats.errors++
    log.error('razorpay_reconcile_draft_expiry_failed', { error: draftErr.message })
  } else {
    stats.expired += drafts?.length ?? 0
  }

  const { data: open, error } = await admin
    .from('razorpay_payment_attempts')
    .select('id, gym_id, razorpay_order_id, created_at')
    .eq('status', 'created')
    .lt('created_at', new Date(now.getTime() - MIN_AGE_MS).toISOString())
    .order('created_at', { ascending: true })
    .limit(BATCH)
  if (error) {
    stats.errors++
    log.error('razorpay_reconcile_read_failed', { error: error.message })
    return stats
  }

  const tokens = new Map<string, GymAccessToken | null>()
  const store = supabaseTokenStore(admin)

  for (const row of open ?? []) {
    if (Date.now() - started > budgetMs) break
    stats.checked++
    const old = now.getTime() - Date.parse(row.created_at) > ORDER_EXPIRY_MS
    try {
      if (!tokens.has(row.gym_id)) {
        try {
          tokens.set(row.gym_id, await getGymAccessToken(row.gym_id, { store }))
        } catch (err) {
          if (!(err instanceof RazorpayNotConnectedError)) throw err
          tokens.set(row.gym_id, null)
        }
      }
      const token = tokens.get(row.gym_id)
      let applied = false
      if (token && row.razorpay_order_id) {
        const payments = await fetchOrderPayments(token.accessToken, row.razorpay_order_id)
        for (const p of payments) {
          if (p.status !== 'captured' && p.status !== 'authorized' && p.status !== 'refunded') continue
          const res = await confirmRazorpayPayment(admin, p, token.accountId, token.accessToken)
          if (res.result === 'applied') stats.applied++
          if (res.result !== 'not_captured' && res.result !== 'unknown_order') applied = true
        }
      }
      // A disconnected gym's old orders cannot be checked any more; they expire like unpaid ones.
      if (!applied && old) {
        const { data: exp, error: expErr } = await admin
          .from('razorpay_payment_attempts')
          .update({ status: 'expired', updated_at: new Date().toISOString() })
          .eq('id', row.id)
          .eq('status', 'created')
          .select('id')
        if (expErr) throw new Error(expErr.message)
        stats.expired += exp?.length ?? 0
      }
    } catch (err) {
      stats.errors++
      log.error('razorpay_reconcile_attempt_failed', {
        attemptId: row.id, error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  log.info('razorpay_reconcile_done', { ...stats })
  return stats
}
