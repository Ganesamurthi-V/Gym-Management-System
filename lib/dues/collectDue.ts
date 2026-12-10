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
 * Writes through collect_due_payment() like app/api/dues/collect/route.ts. Unlike the route it never
 * silently collects less than asked: an amount above the pending balance is refused, because the owner confirmed an exact figure.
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
  // The pre-check above is the stricter MCP rule; the write itself is the same atomic RPC the Dues
  // page uses (row lock, balance and ledger in one transaction). If a concurrent payment lowered the
  // balance since the read, the RPC caps to what was still due and we report what was really collected.
  const { data: result, error: rpcError } = await supabase.rpc('collect_due_payment', {
    p_member_id: memberId,
    p_payment_mode: paymentMode,
    p_amount: amount,
  })
  if (rpcError || !result) {
    if (rpcError?.message === 'NOT_FOUND') return { ok: false, code: 'NOT_FOUND' }
    if (rpcError?.message === 'NOTHING_DUE') return { ok: false, code: 'NOTHING_DUE', pending: 0 }
    log.error('collectDue: collect_due_payment failed', rpcError)
    return { ok: false, code: 'DATABASE_ERROR' }
  }
  const { collected, newPending } = result as { collected: number; newPending: number }

  await Promise.all([
    deleteCache(cacheKeys.paymentsAll(gymId)),
    deleteCache(cacheKeys.dashboard(gymId, todayIST())),
  ])

  return { ok: true, collected, newPending }
}
