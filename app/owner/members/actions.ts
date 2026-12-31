'use server'

import { createClient } from '@/lib/supabase/server'
import { sanitizeRow } from '@/lib/export/sanitizeCell'
import { getMemberStatus } from '@/lib/utils'
import { formatMemberId } from '@/types'
import { gymIsWritable } from '@/lib/subscription-utils'
import { SUBSCRIPTION_ENDED_MESSAGE } from '@/lib/subscriptionGuard'
import { fetchAllRows } from '@/lib/supabase/fetch-all'

// Columns gymIsWritable needs (same set as getOwnerGymRow in member-app/actions.ts).
const GYM_GATE_COLUMNS = 'id, is_active, subscription_status, plan_type, trial_ends_at, subscription_ends_at'

// Our own thrown messages are safe to show; anything else (e.g. a raw Postgres or
// PostgREST error) stays in the server log so internals never reach the browser.
const SAFE_ERRORS = new Set(['Unauthorized', 'Unauthorized Gym Access', SUBSCRIPTION_ENDED_MESSAGE])
function clientError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : ''
  if (SAFE_ERRORS.has(msg)) return msg
  console.error(fallback, err)
  return fallback
}


export async function exportMembersToExcelAction(
  gymId: string, 
  statusFilter: string, 
  dateFrom: string, 
  dateTo: string
) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error("Unauthorized")

    // Verify ownership
    const { data: gym } = await supabase.from('gyms').select(GYM_GATE_COLUMNS).eq('id', gymId).eq('owner_id', user.id).single()
    if (!gym) throw new Error("Unauthorized Gym Access")
    // Same gate as withAuth, which refuses reads too: a lapsed or banned gym must not keep exporting
    // tenant data through this public action endpoint.
    if (!gymIsWritable(gym)) throw new Error(SUBSCRIPTION_ENDED_MESSAGE)

    // Paged, because one request returns at most 1000 rows.
    // We only need fields for export
    const members = await fetchAllRows<any>((from, to) => supabase
      .from('members')
      .select(`
        id, gym_id, member_number, name, phone, gender, age, area, pending_amount, created_at, legacy_member_id,
        memberships!fk_memberships_member_same_gym(
          plan, start_date, end_date, amount, category, created_at
        )
      `)
      .eq('gym_id', gym.id)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to))

    // Transform and map status
    let mapped = members.map((m: any) => {
      const memberships = m.memberships ?? []
      const sortedByCreated = [...memberships].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      const latest = sortedByCreated[0] ?? null
      
      const sortedByStartDate = [...memberships].sort((a, b) => {
        const dateA = a.start_date ? new Date(a.start_date).getTime() : 0
        const dateB = b.start_date ? new Date(b.start_date).getTime() : 0
        return dateA - dateB
      })
      const oldest = sortedByStartDate[0] ?? null
      const join_date = oldest?.start_date?.substring(0, 10) || m.created_at?.substring(0, 10) || ""
      const status = latest ? getMemberStatus(latest.end_date) : 'expired'

      return {
        ...m,
        latest_membership: latest,
        status,
        join_date
      }
    })

    // Apply filters
    if (statusFilter !== 'all') {
      mapped = mapped.filter(m => m.status === statusFilter)
    }

    // All three are 'YYYY-MM-DD', so they compare as strings. Either end may be left blank.
    if (dateFrom || dateTo) {
      mapped = mapped.filter(m =>
        m.join_date && (!dateFrom || m.join_date >= dateFrom) && (!dateTo || m.join_date <= dateTo))
    }

    // Generate Excel
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Members')

    ws.columns = [
      { header: 'Member ID',      key: 'num',      width: 15 },
      { header: 'Name',           key: 'name',     width: 25 },
      { header: 'Phone',          key: 'phone',    width: 15 },
      { header: 'Status',         key: 'status',   width: 15 },
      { header: 'Gender',         key: 'gender',   width: 10 },
      { header: 'Age',            key: 'age',      width: 8 },
      { header: 'Area',           key: 'area',     width: 20 },
      { header: 'Pending Dues',   key: 'dues',     width: 15 },
      { header: 'Latest Plan',    key: 'plan',     width: 15 },
      { header: 'Category',       key: 'category', width: 15 },
      { header: 'Join Date',      key: 'joined',   width: 15 },
      { header: 'Plan Starts On', key: 'start',    width: 15 },
      { header: 'Plan Ends On',   key: 'end',      width: 15 },
      { header: 'Legacy ID',      key: 'legacy',   width: 15 },
    ]
    
    ws.getRow(1).font = { bold: true }
    
    mapped.forEach(m => {
      ws.addRow(sanitizeRow({
        num:    m.member_number ? formatMemberId(m.member_number) : '-',
        name:   m.name,
        phone:  m.phone,
        status: m.status.toUpperCase(),
        gender: m.gender ? m.gender.charAt(0).toUpperCase() + m.gender.slice(1) : '-',
        age:    m.age || '-',
        area:   m.area || '-',
        dues:   m.pending_amount || 0,
        plan:   m.latest_membership ? m.latest_membership.plan : '-',
        category: m.latest_membership ? (m.latest_membership.category === 'both' || !m.latest_membership.category ? 'Strength + Cardio' : m.latest_membership.category.charAt(0).toUpperCase() + m.latest_membership.category.slice(1)) : '-',
        joined: m.join_date,
        start:  m.latest_membership?.start_date || '-',
        end:    m.latest_membership?.end_date || '-',
        legacy: m.legacy_member_id || '-',
      }))
    })

    const buffer = await wb.xlsx.writeBuffer()
    // Convert arraybuffer to base64
    const base64 = Buffer.from(buffer).toString('base64')
    
    return { success: true, fileBase64: base64, count: mapped.length }

  } catch (error: any) {
    return { success: false, error: clientError(error, 'Could not export members') }
  }
}
