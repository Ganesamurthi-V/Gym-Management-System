import { createClient } from '@/lib/supabase/server'
import { requireOwnerAccess } from '@/lib/owner/access'
import { DuesClient } from './DuesClient'
import { fetchAllRows } from '@/lib/supabase/fetch-all'

export default async function DuesPage() {
  const { gym } = await requireOwnerAccess()

  const supabase = await createClient()

  // Filter pending_amount > 0 in DB, only fetch needed columns. All of them: the total and the search need everyone.
  // Paged by id, not by balance, because balances change while the pages are read.
  const members = await fetchAllRows<{ id: string; name: string; phone: string; member_number: number; pending_amount: number | null }>(
    (from, to) => supabase
      .from('members')
      .select('id, name, phone, member_number, pending_amount')
      .eq('gym_id', gym.id)
      .gt('pending_amount', 0)
      .order('id')
      .range(from, to),
  ).catch((error: Error) => { throw new Error(`Could not load pending dues: ${error.message}`) })

  // A row that arrives twice (the list shifted between pages) would be counted twice in the total.
  const dueMembers = [...new Map(members.map(m => [m.id, m])).values()]
    .map(m => ({
      id: m.id,
      name: m.name,
      phone: m.phone,
      member_number: m.member_number,
      pending_amount: m.pending_amount ?? 0,
    }))
    .sort((a, b) => b.pending_amount - a.pending_amount)

  return <DuesClient members={dueMembers} gymId={gym.id} />
}
