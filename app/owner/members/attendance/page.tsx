import { todayIST } from '@/lib/utils'
import { addDaysIso } from '@/lib/progress/plan'
import { Suspense } from 'react' // Force recompile
import { createClient } from '@/lib/supabase/server'
import { requireOwnerAccess } from '@/lib/owner/access'
import { AttendanceLogClient } from './AttendanceLogClient'
import { RequestLogger, apiLogger } from '@/lib/logger'

export const revalidate = 0

async function getAttendanceLogs(gymId: string, logger: RequestLogger) {
  logger.info('ENTER getAttendanceLogs')
  const supabase = await createClient()

  logger.start('FETCH_LOGS')
  // Fetch the last 7 days by default to keep the initial load fast
  const { data: logs, error } = await supabase
    .from('attendance')
    .select(`
      id, member_id, gym_id, date, created_at, check_out_time, session,
      members!fk_attendance_member_same_gym ( id, name, member_number, phone )
    `)
    .eq('gym_id', gymId)
    .gte('date', addDaysIso(todayIST(), -7))
    .order('date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1000)

  logger.end('FETCH_LOGS')
  if (error) throw error

  return logs ?? []
}

export default async function AttendanceLogPage() {
  const logger = apiLogger('ATTENDANCE_LOG')
  
  try {
    logger.start('AUTH')
    const { gym } = await requireOwnerAccess()
    logger.end('AUTH')

    const logs = await getAttendanceLogs(gym.id, logger)
    logger.summary(200)

    return (
      <Suspense fallback={<div className="p-8 text-center text-slate-500">Loading attendance...</div>}>
        <AttendanceLogClient initialLogs={logs} gymId={gym.id} />
      </Suspense>
    )
  } catch (error: any) {
    logger.error('ERROR', error)
    throw error
  }
}
