import { createClient } from '@/lib/supabase/server'
import { requireOwnerAccess } from '@/lib/owner/access'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { PaymentsClient } from './PaymentsClient'
import { subMonths, format } from 'date-fns'
import { startPageTimer, timed } from '@/lib/perf'

/**
 * REMOVED: the 300s Upstash `payments_page:12mo` cache.
 *
 * The cached payload was ~31KB and this project's Upstash instance takes
 * ~1850ms (median) to GET that over its REST API, versus ~396ms to run the four
 * queries below concurrently against Postgres. The cache was adding roughly
 * 1.4s per page load. See the note on MAX_CACHEABLE_BYTES in lib/cache.ts.
 */
export default async function PaymentsPage() {
  const done = startPageTimer('payments')
  const { gym } = await requireOwnerAccess()

  const data = await (async () => {
    const supabase = await createClient()

    const twelveMonthsAgo = format(subMonths(new Date(), 12), 'yyyy-MM-dd')

    const [paymentsRes, productSalesRes, pendingMembersRes, duePaymentsRes] = await timed('payments (4 parallel)', () => Promise.all([
      supabase
        .from('memberships')
        .select('id, member_id, plan, start_date, end_date, amount, admission_fee, due_amount, payment_mode, created_at, member:members!fk_memberships_member_same_gym(id, name, phone, member_number, is_imported)')
        .eq('gym_id', gym.id)
        .gte('created_at', twelveMonthsAgo)
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase
        .from('inventory_sales')
        .select('id, product_name, variant_name, quantity, unit_price, total_price, payment_mode, sold_at')
        .eq('gym_id', gym.id)
        .gte('sold_at', twelveMonthsAgo)
        .order('sold_at', { ascending: false })
        .limit(500),
      supabase
        .from('members')
        .select('id, name, phone, member_number, pending_amount')
        .eq('gym_id', gym.id)
        .gt('pending_amount', 0)
        .order('pending_amount', { ascending: false })
        .limit(200),
      supabase
        .from('due_payments')
        .select('id, member_id, amount, payment_mode, created_at, member:members!fk_due_payments_member_same_gym(id, name, phone, member_number)')
        .eq('gym_id', gym.id)
        .gte('created_at', twelveMonthsAgo)
        .order('created_at', { ascending: false })
        .limit(500),
    ]))

    if (paymentsRes.error) throw new Error(`Could not load payments: ${paymentsRes.error.message}`)
    if (productSalesRes.error) throw new Error(`Could not load product sales: ${productSalesRes.error.message}`)
    if (pendingMembersRes.error) throw new Error(`Could not load pending dues: ${pendingMembersRes.error.message}`)
    if (duePaymentsRes.error) throw new Error(`Could not load due payments: ${duePaymentsRes.error.message}`)

    // A membership is a renewal when the same member has an earlier one. The list is capped at 12 months, so
    // members whose first plan is older than that are looked up separately.
    const rows = paymentsRes.data ?? []
    const memberIds = Array.from(new Set(rows.map(r => r.member_id)))
    // 100 ids per request: they travel in the URL, and 1,000 of them fail. At most 10 requests here.
    const older = await Promise.all(Array.from({ length: Math.ceil(memberIds.length / 100) }, (_, i) =>
      fetchAllRows<{ member_id: string }>((from, to) => supabase
        .from('memberships')
        .select('member_id')
        .eq('gym_id', gym.id)
        .in('member_id', memberIds.slice(i * 100, (i + 1) * 100))
        .lt('created_at', twelveMonthsAgo)
        .order('id')
        .range(from, to)),
    )).catch((e: Error) => { throw new Error(`Could not load earlier memberships: ${e.message}`) })
    const hasOlder = new Set(older.flat().map(r => r.member_id))
    const firstSeen = new Map<string, string>()
    for (const r of rows) {
      const seen = firstSeen.get(r.member_id)
      if (seen === undefined || r.created_at < seen) firstSeen.set(r.member_id, r.created_at)
    }
    const payments = rows.map(r => ({
      ...r,
      is_renewal: hasOlder.has(r.member_id) || firstSeen.get(r.member_id) !== r.created_at,
    }))

    return {
      payments,
      productSales: productSalesRes.data ?? [],
      pendingMembers: pendingMembersRes.data ?? [],
      duePayments: duePaymentsRes.data ?? [],
    }
  })()

  done()

  return (
    <PaymentsClient
      payments={data.payments as any}
      productSales={data.productSales}
      duePayments={data.duePayments as any}
      pendingMembers={data.pendingMembers}
      gymId={gym.id}
    />
  )
}
