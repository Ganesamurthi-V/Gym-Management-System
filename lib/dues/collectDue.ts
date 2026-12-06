import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { deleteCache } from '@/lib/cache'
import { cacheKeys } from '@/lib/cache-keys'
import { todayIST } from '@/lib/utils'

export type CollectDueResult =
  | { ok: true; collected: number; newPending: number }
  | { ok: false; code: 'NOT_FOUND' | 'NOTHING_DUE' | 'AMOUNT_EXCEEDS_DUE' | 'CONFLICT' | 'DATABASE_ERROR'; pending?: number }

/**
 * Collect a due payment: lower members.pending_amount and write the due_payments ledger row.
 * Same steps as app/api/dues/collect/route.ts (optimistic lock on the balance read, ledger
 * insert with the balance restored if it fails, cache bust). Kept as a copy rather than
 * extracted from the route because __tests__/security/ownerRoutesHardening.test.ts pins that
 * route's source. Unlike the route it never silently collects less than asked: an amount
 * above the pending balance is refused, because the owner confirmed an exact figure.
 */
export async function collectDue(
  supabase: SupabaseClient,
  args: { gymId: string; memberId: string; amount: number; paymentMode: 'cash' | 'upi' | 'card' },
  log: { error: (msg: string, err?: unknown) => void },
): Promise<CollectDueResult> {
  const { gymId, memberId, amount, paymentMode } = args

  const { data: member, error: readError } = await supabase
    .from('members')
    .select('id, pending_amount')
    .eq('id', memberId)
    .eq('gym_id', gymId)
    .maybeSingle()
  if (readError) {
    log.error('collectDue: member read failed', readError)
    return { ok: false, code: 'DATABASE_ERROR' }
  }
  if (!member) return { ok: false, code: 'NOT_FOUND' }

  const currentPending = member.pending_amount ?? 0
  if (currentPending <= 0) return { ok: false, code: 'NOTHING_DUE', pending: 0 }
  if (amount > currentPending) return { ok: false, code: 'AMOUNT_EXCEEDS_DUE', pending: currentPending }
  const newPending = currentPending - amount

  // Optimistic lock: two simultaneous collections must not both subtract from one starting value.
  const { data: updated, error: updateError } = await supabase
    .from('members')
    .update({ pending_amount: newPending })
    .eq('id', memberId)
    .eq('gym_id', gymId)
    .eq('pending_amount', currentPending)
    .select('id')
  if (updateError) {
    log.error('collectDue: could not update pending amount', updateError)
    return { ok: false, code: 'DATABASE_ERROR' }
  }
  if (!updated || updated.length === 0) return { ok: false, code: 'CONFLICT' }

  const { error: ledgerError } = await supabase.from('due_payments').insert({
    gym_id: gymId,
    member_id: memberId,
    amount,
    payment_mode: paymentMode,
  })
  if (ledgerError) {
    log.error('collectDue: ledger insert failed; restoring balance', ledgerError)
    // Conditional on the balance we wrote: if a concurrent payment changed it since, do not overwrite that.
    const { data: restored, error: restoreError } = await supabase
      .from('members')
      .update({ pending_amount: currentPending })
      .eq('id', memberId)
      .eq('gym_id', gymId)
      .eq('pending_amount', newPending)
      .select('id')
    if (restoreError || !restored || restored.length === 0) {
      log.error('collectDue: could not restore balance after ledger failure', restoreError ?? 'balance changed concurrently')
    }
    return { ok: false, code: 'DATABASE_ERROR' }
  }

  await Promise.all([
    deleteCache(cacheKeys.paymentsAll(gymId)),
    deleteCache(cacheKeys.dashboard(gymId, todayIST())),
  ])

  return { ok: true, collected: amount, newPending }
}
