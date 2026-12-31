import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import { requireOwnerAccess } from '@/lib/owner/access'
import { getMemberStatus, getDaysRemaining, todayIST } from '@/lib/utils'
import { DashboardClient } from './DashboardClient'
import { DashboardSkeleton } from './DashboardSkeleton'
import { addDays } from '@/lib/gamification/periods'
import { isImportedMembership } from '@/lib/payments/import-membership'

import { countPendingRenewals } from '@/lib/owner/renewal-data'
import { cacheWrapper } from '@/lib/cache'
import { apiLogger, type RequestLogger } from '@/lib/logger'

async function getDashboardData(gymId: string, logger: RequestLogger) {
  const today = todayIST()
  const cacheKey = `gym:${gymId}:dashboard:${today}`

  return cacheWrapper(cacheKey, 300, async () => {
    const supabase = await createClient()

    // Try RPC first (Phase 4 optimization)
    logger.start('RPC get_gym_dashboard')
    const { data: rpcData, error: rpcError } = await supabase.rpc('get_gym_dashboard', { p_gym_id: gymId, p_today: today })
    logger.end('RPC get_gym_dashboard')
    
    if (!rpcError && rpcData) {
      return rpcData as { stats: any, expiringMembers: any[] }
    }

    // Fallback to JS aggregation if RPC is not yet created in the DB
    console.warn('Fallback to JS aggregation for Dashboard. Please run the dashboard RPC migration.')
    
    // Only fetch memberships expiring within last/next year to prevent full table scan
    const oneYearAgo = addDays(today, -365)
    // Today's IST calendar day as a UTC range on created_at, as in get_gym_dashboard().
    const dayStart = new Date(`${today}T00:00:00+05:30`).toISOString()
    const dayEnd = new Date(`${addDays(today, 1)}T00:00:00+05:30`).toISOString()

    logger.start('DB_QUERIES')
    const [membershipsRes, attendanceRes, todayPaymentsRes, duesRes, todayDuePaymentsRes] = await Promise.all([
      supabase
        .from('memberships')
        .select('member_id, end_date, member:members!fk_memberships_member_same_gym(id, name, phone, member_number)')
        .eq('gym_id', gymId)
        .gte('end_date', oneYearAgo)
        .order('created_at', { ascending: false }),
      supabase.from('attendance').select('*', { count: 'exact', head: true }).eq('gym_id', gymId).eq('date', today),
      supabase.from('memberships').select('amount, admission_fee, due_amount, start_date, created_at, member:members!fk_memberships_member_same_gym(is_imported)').eq('gym_id', gymId).gte('created_at', dayStart).lt('created_at', dayEnd),
      supabase.from('members').select('pending_amount').eq('gym_id', gymId).gt('pending_amount', 0),
      supabase.from('due_payments').select('amount').eq('gym_id', gymId).gte('created_at', dayStart).lt('created_at', dayEnd),
    ])
    logger.end('DB_QUERIES')

    // Throwing also keeps cacheWrapper from storing zeros for 5 minutes.
    const failed = [membershipsRes, attendanceRes, todayPaymentsRes, duesRes, todayDuePaymentsRes].find(r => r.error)
    if (failed?.error) throw new Error(`Could not load the dashboard: ${failed.error.message}`)

    const memberMap = new Map<string, any>()
    for (const m of membershipsRes.data ?? []) {
      if (!m.member || memberMap.has(m.member_id)) continue
      const status = getMemberStatus(m.end_date)
      const daysRemaining = getDaysRemaining(m.end_date)
      memberMap.set(m.member_id, { ...(m.member as any), latest_membership: m as any, status, days_remaining: daysRemaining })
    }

    const allMembers = Array.from(memberMap.values()) as any[]
    const expiringThisWeek = allMembers.filter(m => m.status === 'expiring')

    // Money taken today, the same rule as get_gym_dashboard(): what was paid at sale (the unpaid part is
    // left out, or it would count twice once collected) plus dues collected today. Imported memberships are
    // plans paid before joining GymFlow, not today's money.
    const todayCollection =
      (todayPaymentsRes.data ?? []).filter(p => !isImportedMembership(p as any)).reduce((s, p) => s + p.amount + (p.admission_fee ?? 0) - (p.due_amount ?? 0), 0) +
      (todayDuePaymentsRes.data ?? []).reduce((s, p) => s + (p.amount ?? 0), 0)
    const totalDues = (duesRes.data ?? []).reduce((s, m) => s + (m.pending_amount ?? 0), 0)

    return {
      stats: {
        total_active: allMembers.filter(m => m.status === 'active' || m.status === 'expiring').length,
        expiring_this_week: expiringThisWeek.length,
        expired_count: allMembers.filter(m => m.status === 'expired').length,
        today_attendance: attendanceRes.count ?? 0,
        today_collection: todayCollection,
        total_dues: totalDues,
      },
      expiringMembers: expiringThisWeek.sort((a, b) => a.days_remaining - b.days_remaining),
    }
  })
}

/** All members of the gym, the same count the Members page shows. Fresh, not cached, so a member just added shows. */
async function countMembers(gymId: string): Promise<number> {
  const supabase = await createClient()
  const { count, error } = await supabase
    .from('members')
    .select('id', { count: 'exact', head: true })
    .eq('gym_id', gymId)
  if (error) throw new Error(`Could not load the member count: ${error.message}`)
  return count ?? 0
}

async function DashboardData({ gym }: { gym: { id: string; name: string } }) {
  const logger = apiLogger('DASHBOARD')
  try {
    logger.start('CACHE')
    // Independent queries: the cached stats and the fresh (never cached) pending-renewals and member counts.
    const [dashboardData, pendingRenewals, totalMembers] = await Promise.all([
      getDashboardData(gym.id, logger),
      countPendingRenewals(gym.id),
      countMembers(gym.id),
    ])
    logger.end('CACHE')

    logger.summary(200)

    return (
      <DashboardClient gymName={gym.name} stats={dashboardData.stats} expiringMembers={dashboardData.expiringMembers} gymId={gym.id} pendingRenewals={pendingRenewals} totalMembers={totalMembers} />
    )
  } catch (error: any) {
    logger.error('ERROR', error)
    throw error
  }
}

export default async function DashboardPage() {
  const { gym } = await requireOwnerAccess()

  // DashboardClient takes stats, expiring list and the renewals banner as one prop bundle, so
  // the data sits behind a single boundary rather than one per value.
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardData gym={gym} />
    </Suspense>
  )
}
