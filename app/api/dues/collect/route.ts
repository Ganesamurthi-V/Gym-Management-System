import { NextRequest, NextResponse } from 'next/server'
import { withAuth, isValidUUID } from '@/lib/api/withAuth'
import { claimIdempotencyKey, settlesIdempotencyKey } from '@/lib/api/idempotency'
import { deleteCache } from '@/lib/cache'
import { cacheKeys } from '@/lib/cache-keys'
import { todayIST } from '@/lib/utils'

export const dynamic = 'force-dynamic'

/**
 * POST /api/dues/collect
 *
 * Collect a due payment from a member. collect_due_payment() lowers pending_amount and
 * records the due_payment entry in one transaction.
 *
 * Body: { member_id, amount, payment_mode }
 */
export const POST = settlesIdempotencyKey(withAuth('DUES_COLLECT', async (req: NextRequest, { supabase, gym, log }) => {
  let body: { member_id?: string; amount?: number; payment_mode?: string }
  try { body = await req.json() } catch {
    return NextResponse.json(
      { success: false, error: { code: 'BAD_REQUEST', message: 'Invalid JSON' } },
      { status: 400 }
    )
  }

  const { member_id, amount, payment_mode } = body

  if (!member_id || !isValidUUID(member_id)) {
    return NextResponse.json(
      { success: false, error: { code: 'BAD_REQUEST', message: 'Valid member_id is required' } },
      { status: 400 }
    )
  }

  // Integer only: members.pending_amount and due_payments.amount are INTEGER columns, so a
  // fractional amount would fail the DB cast after the fact and surface as a 500.
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0 || amount > 10_000_000) {
    return NextResponse.json(
      { success: false, error: { code: 'BAD_REQUEST', message: 'amount must be a positive whole number' } },
      { status: 400 }
    )
  }

  if (!payment_mode || !['cash', 'upi', 'card'].includes(payment_mode)) {
    return NextResponse.json(
      { success: false, error: { code: 'BAD_REQUEST', message: 'payment_mode must be cash, upi, or card' } },
      { status: 400 }
    )
  }

  // Double-tap guard: claimed only after validation so a 400 does not burn the key.
  const duplicate = await claimIdempotencyKey(req, gym.id, 'dues-collect')
  if (duplicate) return duplicate

  // One transaction in the database: locks the member row, lowers the balance and writes the ledger
  // row together. The member is resolved under the caller's RLS (another gym's member is NOT_FOUND)
  // and the ledger gym_id comes from that row, so nothing here trusts the client for tenancy.
  // An amount above the balance is capped to the balance inside the lock.
  const { data: result, error: rpcError } = await supabase.rpc('collect_due_payment', {
    p_member_id: member_id,
    p_payment_mode: payment_mode,
    p_amount: amount,
  })
  if (rpcError || !result) {
    if (rpcError?.message === 'NOT_FOUND') {
      return NextResponse.json(
        { success: false, error: { code: 'FORBIDDEN', message: 'Member does not belong to your gym' } },
        { status: 403 }
      )
    }
    if (rpcError?.message === 'NOTHING_DUE') {
      return NextResponse.json(
        { success: false, error: { code: 'NOTHING_DUE', message: 'This member has no pending amount' } },
        { status: 409 }
      )
    }
    if (rpcError?.message === 'INVALID_AMOUNT') {
      return NextResponse.json(
        { success: false, error: { code: 'BAD_REQUEST', message: 'amount must be a positive whole number' } },
        { status: 400 }
      )
    }
    log.error('Could not collect due payment', rpcError)
    return NextResponse.json(
      { success: false, error: { code: 'DATABASE_ERROR', message: 'Could not record the payment. Please try again.' } },
      { status: 500 }
    )
  }
  const { collected, newPending } = result as { collected: number; newPending: number }

  // Bust caches
  await Promise.all([
    deleteCache(cacheKeys.paymentsAll(gym.id)),
    deleteCache(cacheKeys.dashboard(gym.id, todayIST())),
  ])

  return NextResponse.json(
    { success: true, data: { collected, new_pending: newPending } },
    { headers: { 'Cache-Control': 'private, no-store' } }
  )
}))
