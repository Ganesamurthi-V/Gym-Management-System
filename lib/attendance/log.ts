import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/fetch-all'

/** A busy gym's whole history is too long for one request. The screen says so when the list is cut. */
export const ATTENDANCE_LOG_MAX = 5000

const LOG_COLUMNS = `
  id, member_id, gym_id, date, created_at, check_out_time, session,
  members!fk_attendance_member_same_gym ( id, name, member_number, phone )
`

/**
 * The gym's visits, newest first. `start` / `end` are a day ('YYYY-MM-DD') or a full ISO timestamp,
 * already validated by the caller. `cut` means older visits exist than the ones returned.
 */
export async function readAttendanceLog(
  db: SupabaseClient,
  gymId: string,
  { start, end, session = 'all' }: { start?: string | null; end?: string | null; session?: 'all' | 'morning' | 'evening' },
) {
  const rows = await fetchAllRows<{ id: string; [column: string]: unknown }>((from, to) => {
    let query = db.from('attendance').select(LOG_COLUMNS).eq('gym_id', gymId)

    if (start) {
      query = start.includes('T') ? query.gte('created_at', new Date(start).toISOString()) : query.gte('date', start)
    }
    if (end) {
      query = end.includes('T') ? query.lte('created_at', new Date(end).toISOString()) : query.lte('date', end)
    }
    if (session !== 'all') {
      query = query.eq('session', session)
    }

    return query
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to)
  }, ATTENDANCE_LOG_MAX + 1) // one more than is shown, to know whether there are more

  // A check-in while the pages are read shifts the rows, so one can arrive twice.
  const unique = [...new Map(rows.map(row => [row.id, row])).values()]
  return { rows: unique.slice(0, ATTENDANCE_LOG_MAX), cut: rows.length > ATTENDANCE_LOG_MAX }
}
