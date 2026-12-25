import { NextRequest, NextResponse } from 'next/server'
import { withAuth, isValidUUID } from '@/lib/api/withAuth'
import { claimIdempotencyKey, settlesIdempotencyKey } from '@/lib/api/idempotency'
import { deleteCache } from '@/lib/cache'
import { cacheKeys } from '@/lib/cache-keys'
import { todayIST } from '@/lib/utils'

export const dynamic = 'force-dynamic'

/**
 * POST /api/dues/mark-paid
 *
 * Mark a member's pending amount as fully paid: collects the whole balance as a cash
 * due_payments entry via collect_due_payment().
 *
 * Body: { member_id }
 */
export const POST = settlesIdempotencyKey(withAuth('DUES_MARK_PAID', async (req: NextRequest, { supabase, gym, log }) => {
  let body: { member_id?: string }
  try { body = await req.json() } catch {
    return NextResponse.json(
      { success: false, error: { code: 'BAD_REQUEST', message: 'Invalid JSON' } },
      { status: 400 }
    )
  }

  const { member_id } = body

  if (!member_id || !isValidUUID(member_id)) {
    return NextResponse.json(
      { success: false, error: { code: 'BAD_REQUEST', message: 'Valid member_id is required' } },
      { status: 400 }
    )
  }

  // Double-tap guard: claimed only after validation so a 400 does not burn the key.
  const duplicate = await claimIdempotencyKey(req, gym.id, 'dues-mark-paid')
  if (duplicate) return duplicate

  // Mark Paid is a full collection: a NULL amount means "everything pending", decided inside the
  // row lock so a concurrent Collect cannot change it underneath. It writes the same due_payments
  // ledger row as Collect so the money shows in payment history and revenue. There is no mode
  // picker on this action, so it is recorded as cash (the Dues page default).
  const { error } = await supabase.rpc('collect_due_payment', {
    p_member_id: member_id,
    p_payment_mode: 'cash',
    p_amount: null,
  })

  if (error && error.message === 'NOT_FOUND') {
    return NextResponse.json(
      { success: false, error: { code: 'FORBIDDEN', message: 'Member does not belong to your gym' } },
      { status: 403 }
    )
  }
  // Nothing pending already: the goal state, so a repeat tap is a success without a ledger row.
  if (error && error.message !== 'NOTHING_DUE') {
    log.error('Could not mark dues paid', error)
    return NextResponse.json(
      { success: false, error: { code: 'DATABASE_ERROR', message: 'Could not update the balance. Please try again.' } },
      { status: 500 }
    )
  }

  await Promise.all([
    deleteCache(cacheKeys.paymentsAll(gym.id)),
    deleteCache(cacheKeys.dashboard(gym.id, todayIST())),
  ])

  return NextResponse.json(
    { success: true, data: { member_id } },
    { headers: { 'Cache-Control': 'private, no-store' } }
  )
}))
