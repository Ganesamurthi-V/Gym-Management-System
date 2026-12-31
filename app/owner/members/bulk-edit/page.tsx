import { createClient } from '@/lib/supabase/server'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { EditMembersClient } from './BulkEditClient'
import type { MemberRow } from './changedFields'

export default async function EditMembersPage() {
  const { requireOwnerAccess } = await import('@/lib/owner/access')
  const { gym } = await requireOwnerAccess()

  const supabase = await createClient()

  const members = await fetchAllRows<MemberRow>((from, to) => supabase
    .from('members')
    .select('id, member_number, name, phone, gender, age, area, pending_amount')
    .eq('gym_id', gym.id)
    .order('member_number', { ascending: true })
    .order('id')
    .range(from, to))

  return <EditMembersClient members={members} />
}
