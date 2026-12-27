import { createClient } from '@/lib/supabase/server'
import { requireOwnerAccess } from '@/lib/owner/access'
import { AttendanceClient } from './AttendanceClient'
import { todayIST } from '@/lib/utils'

export const revalidate = 0

export default async function AttendancePage() {
  const { gym } = await requireOwnerAccess()

  const today = todayIST()
  const supabase = await createClient()

  // Today's count, plus the newest row ids so the kiosk never counts its own check-in twice.
  const { count, data, error } = await supabase
    .from('attendance')
    .select('id', { count: 'exact' })
    .eq('gym_id', gym.id)
    .eq('date', today)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) throw new Error(`Could not load today's attendance: ${error.message}`)

  return (
    <AttendanceClient
      gymId={gym.id}
      gymName={gym.name}
      today={today}
      present={{ total: count ?? 0, ids: (data ?? []).map(r => r.id as string) }}
    />
  )
}
