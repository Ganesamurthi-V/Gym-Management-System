import { createClient } from '@/lib/supabase/server'
import { requireOwnerAccess } from '@/lib/owner/access'
import { DuesClient } from './DuesClient'

export default async function DuesPage() {
  const { gym } = await requireOwnerAccess()

  const supabase = await createClient()

  // Filter pending_amount > 0 in DB, only fetch needed columns
  const { data: members, error } = await supabase
    .from('members')
    .select('id, name, phone, member_number, pending_amount')
    .eq('gym_id', gym.id)
    .gt('pending_amount', 0)
    .order('pending_amount', { ascending: false })
    .limit(500)
  if (error) throw new Error(`Could not load pending dues: ${error.message}`)

  const dueMembers = (members ?? [])
    .map(m => ({
      id: m.id,
      name: m.name,
      phone: m.phone,
      member_number: m.member_number,
      pending_amount: m.pending_amount ?? 0,
    }))

  return <DuesClient members={dueMembers} gymId={gym.id} />
}
