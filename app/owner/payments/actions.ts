'use server'

import { createClient } from '@/lib/supabase/server'
import { cacheWrapper } from '@/lib/cache'
import { logger } from '@/lib/logger'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { markRenewals, uniqueById } from '@/lib/payments/rows'
import { gymIsWritable } from '@/lib/subscription-utils'
import { SUBSCRIPTION_ENDED_MESSAGE } from '@/lib/subscriptionGuard'

export async function getAllTimePayments(gymId: string) {
  // Auth gate — MUST run before cache lookup.
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { data: gym } = await supabase
    .from('gyms')
    .select('id, is_active, subscription_status, plan_type, trial_ends_at, subscription_ends_at')
    .eq('id', gymId)
    .eq('owner_id', user.id)
    .single()
  if (!gym) throw new Error('Forbidden')
  // Same gate as withAuth, which refuses reads too. Also runs before the cache lookup so a cached
  // payload is never served to a lapsed or banned gym. The caller feeds both the All-time view and
  // the export, so it is not export-only and gets the full gate.
  if (!gymIsWritable(gym)) throw new Error(SUBSCRIPTION_ENDED_MESSAGE)

  const cacheKey = `gym:${gymId}:payments_page:allTime`

  return cacheWrapper(cacheKey, 300, async () => {
    // Every row, a page at a time. Oldest first: a row added meanwhile lands at the end. The client sorts for display.
    const [payments, productSales, duePayments] = await Promise.all([
      fetchAllRows<{ id: string; member_id: string; created_at: string }>((from, to) => supabase
        .from('memberships')
        .select('id, member_id, plan, start_date, end_date, amount, admission_fee, due_amount, payment_mode, created_at, member:members!fk_memberships_member_same_gym(id, name, phone, member_number, is_imported)')
        .eq('gym_id', gymId)
        .order('created_at')
        .order('id')
        .range(from, to)),
      fetchAllRows<{ id: string }>((from, to) => supabase
        .from('inventory_sales')
        .select('id, product_name, variant_name, quantity, unit_price, total_price, payment_mode, sold_at')
        .eq('gym_id', gymId)
        .order('sold_at')
        .order('id')
        .range(from, to)),
      fetchAllRows<{ id: string }>((from, to) => supabase
        .from('due_payments')
        .select('id, member_id, amount, payment_mode, created_at, member:members!fk_due_payments_member_same_gym(id, name, phone, member_number)')
        .eq('gym_id', gymId)
        .order('created_at')
        .order('id')
        .range(from, to)),
    // Thrown, so a failed page is neither shown as a smaller total nor cached as that for 5 minutes.
    ]).catch((e: Error) => {
      logger.error('all_time_payments_failed', { error: e.message })
      throw new Error('Could not load payments')
    })

    return {
      payments: markRenewals(uniqueById(payments)),
      productSales: uniqueById(productSales),
      duePayments: uniqueById(duePayments),
    }
  })
}
