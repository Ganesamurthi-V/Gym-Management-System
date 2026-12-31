import { Suspense } from 'react' // Force recompile
import { createClient } from '@/lib/supabase/server'
import { requireOwnerAccess } from '@/lib/owner/access'
import { addDaysIso } from '@/lib/progress/plan'
import { todayIST } from '@/lib/utils'
import { AttendanceLogClient } from './AttendanceLogClient'
import { RequestLogger, apiLogger } from '@/lib/logger'
import { readAttendanceLog } from '@/lib/attendance/log'

export const revalidate = 0

async function getAttendanceLogs(gymId: string, logger: RequestLogger) {
  logger.info('ENTER getAttendanceLogs')
  const supabase = await createClient()

  logger.start('FETCH_LOGS')
  // Fetch the last 7 days by default to keep the initial load fast
  const logs = await readAttendanceLog(supabase, gymId, { start: addDaysIso(todayIST(), -7) })

  logger.end('FETCH_LOGS')

  return logs
}

export default async function AttendanceLogPage() {
  const logger = apiLogger('ATTENDANCE_LOG')
  
  try {
    logger.start('AUTH')
    const { gym } = await requireOwnerAccess()
    logger.end('AUTH')

    const { rows, cut } = await getAttendanceLogs(gym.id, logger)
    logger.summary(200)

    return (
      <Suspense fallback={<div className="p-8 text-center text-slate-500">Loading attendance...</div>}>
        <AttendanceLogClient initialLogs={rows} initialCut={cut} gymId={gym.id} />
      </Suspense>
    )
  } catch (error: any) {
    logger.error('ERROR', error)
    throw error
  }
}
