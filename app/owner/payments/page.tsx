import { createClient } from '@/lib/supabase/server'
import { requireOwnerAccess } from '@/lib/owner/access'
import { fetchAllRows, PAGE_SIZE } from '@/lib/supabase/fetch-all'
import { markRenewals, paymentsWindowStart, uniqueById } from '@/lib/payments/rows'
import { isImportedMembership } from '@/lib/payments/import-membership'
import { todayIST } from '@/lib/utils'
import { PaymentsClient } from './PaymentsClient'
import { startPageTimer, timed } from '@/lib/perf'

type Membership = { id: string; member_id: string; created_at: string; start_date: string; member: { is_imported: boolean } | null }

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

    // Only what Today / Week / Month can show, but all of it. Older payments are loaded by getAllTimePayments.
    const since = paymentsWindowStart(todayIST())
    const failed = (what: string) => (e: Error): never => { throw new Error(`Could not load ${what}: ${e.message}`) }

    // Oldest first: a row added while the pages are read lands at the end. The client sorts for display.
    const [rows, productSales, pending, duePayments] = await timed('payments (4 parallel)', () => Promise.all([
      fetchAllRows<Membership>((from, to) => supabase
        .from('memberships')
        .select('id, member_id, plan, start_date, end_date, amount, admission_fee, due_amount, payment_mode, created_at, member:members!fk_memberships_member_same_gym(id, name, phone, member_number, is_imported)')
        .eq('gym_id', gym.id)
        .gte('created_at', since)
        .order('created_at')
        .order('id')
        .range(from, to)).then(uniqueById).catch(failed('payments')),
      fetchAllRows<{ id: string }>((from, to) => supabase
        .from('inventory_sales')
        .select('id, product_name, variant_name, quantity, unit_price, total_price, payment_mode, sold_at')
        .eq('gym_id', gym.id)
        .gte('sold_at', since)
        .order('sold_at')
        .order('id')
        .range(from, to)).then(uniqueById).catch(failed('product sales')),
      fetchAllRows<{ id: string; pending_amount: number }>((from, to) => supabase
        .from('members')
        .select('id, name, phone, member_number, pending_amount')
        .eq('gym_id', gym.id)
        .gt('pending_amount', 0)
        .order('created_at')
        .order('id')
        .range(from, to)).then(uniqueById).catch(failed('pending dues')),
      fetchAllRows<{ id: string }>((from, to) => supabase
        .from('due_payments')
        .select('id, member_id, amount, payment_mode, created_at, member:members!fk_due_payments_member_same_gym(id, name, phone, member_number)')
        .eq('gym_id', gym.id)
        .gte('created_at', since)
        .order('created_at')
        .order('id')
        .range(from, to)).then(uniqueById).catch(failed('due payments')),
    ]))

    // Members whose first plan is older than the window are looked up separately.
    const memberIds = Array.from(new Set(rows.map(r => r.member_id)))
    // 100 ids per request: they travel in the URL, and 1,000 of them fail. At most 5 requests at a time.
    const groups = Array.from({ length: Math.ceil(memberIds.length / 100) }, (_, i) => memberIds.slice(i * 100, (i + 1) * 100))
    const hasEarlier = new Set<string>()
    for (let i = 0; i < groups.length; i += 5) {
      const older = await Promise.all(groups.slice(i, i + 5).map(ids =>
        fetchAllRows<{ member_id: string }>((from, to) => supabase
          .from('memberships')
          .select('member_id')
          .eq('gym_id', gym.id)
          .in('member_id', ids)
          .lt('created_at', since)
          .order('id')
          .range(from, to)),
      )).catch(failed('earlier memberships'))
      for (const r of older.flat()) hasEarlier.add(r.member_id)
    }

    // With nothing paid in the window, the screen must still know whether the gym was ever paid: without that it
    // would tell an owner with older payments "No payments yet".
    let hasOlderPayments = false
    let hasOlderImports = false
    if (!productSales.length && !duePayments.length && rows.every(isImportedMembership)) {
      // One row of each is enough. Members who were not imported have no import records.
      const any = await Promise.all([
        supabase.from('inventory_sales').select('id').eq('gym_id', gym.id).lt('sold_at', since).limit(1),
        supabase.from('due_payments').select('id').eq('gym_id', gym.id).lt('created_at', since).limit(1),
        supabase.from('memberships').select('id, member:members!fk_memberships_member_same_gym!inner(is_imported)')
          .eq('gym_id', gym.id).eq('member.is_imported', false).lt('created_at', since).limit(1),
      ])
      const error = any.find(r => r.error)?.error
      if (error) failed('older payments')(new Error(error.message))
      hasOlderPayments = any.some(r => !!r.data?.length)

      // An imported member's renewal differs from an import record only by its time of day, which the database
      // cannot be asked about. Read newest first, where a renewal is likely to be, and stop at the first one.
      for (let from = 0; !hasOlderPayments; from += PAGE_SIZE) {
        const { data: page, error } = await supabase
          .from('memberships')
          .select('created_at, start_date, member:members!fk_memberships_member_same_gym!inner(is_imported)')
          .eq('gym_id', gym.id)
          .eq('member.is_imported', true)
          .lt('created_at', since)
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, from + PAGE_SIZE - 1)
        if (error) failed('older payments')(new Error(error.message))
        const imports = (page ?? []) as unknown as Membership[]
        if (imports.length) hasOlderImports = true
        hasOlderPayments = imports.some(r => !isImportedMembership(r))
        if (imports.length < PAGE_SIZE) break
      }
    }

    return {
      payments: markRenewals(rows, hasEarlier),
      productSales,
      pendingMembers: pending.sort((a, b) => b.pending_amount - a.pending_amount),
      duePayments,
      hasOlderPayments,
      hasOlderImports,
    }
  })()

  done()

  return (
    <PaymentsClient
      payments={data.payments as any}
      productSales={data.productSales as any}
      duePayments={data.duePayments as any}
      pendingMembers={data.pendingMembers as any}
      hasOlderPayments={data.hasOlderPayments}
      hasOlderImports={data.hasOlderImports}
      gymId={gym.id}
    />
  )
}
