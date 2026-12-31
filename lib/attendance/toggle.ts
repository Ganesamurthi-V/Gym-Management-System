import type { SupabaseClient } from '@supabase/supabase-js'

export type ToggleResult =
  | { ok: true; action: 'check_in' | 'check_out' | 'already_in' | 'already_out'; attendanceId: string | null; checkInTime: string | null; checkOutTime: string | null }
  | { ok: false; step: 'select' | 'insert' | 'update'; error: { message: string } }

/** The row of this member, date and session. */
export type AttendanceRow = { id: string; created_at: string; check_out_time: string | null }

/**
 * The kiosk's check-in / check-out toggle for one member, day and session, shared with device punches.
 * `at` is the instant to record (now for the kiosk, the punch time for a device).
 * `minStayMs` (kiosk): a check-out sooner than this after the check-in changes nothing (`already_in`), because
 * it is almost always the same entry sent again after its reply was lost.
 * `source` is only written for devices so the kiosk insert is unchanged and does not depend on the column.
 * `existing` is that row when the caller already read it (`null` = there is none); left out, it is looked up here.
 */
export async function toggleAttendance(
  db: SupabaseClient,
  args: { gymId: string; memberId: string; date: string; session: 'morning' | 'evening'; at: Date; source?: 'device'; minStayMs?: number; existing?: AttendanceRow | null },
): Promise<ToggleResult> {
  const { gymId, memberId, date, session, at, source, minStayMs = 0 } = args

  let attData = args.existing
  if (attData === undefined) {
    const { data, error: selectError } = await db
      .from('attendance')
      .select('id, created_at, check_out_time')
      .eq('gym_id', gymId)
      .eq('member_id', memberId)
      .eq('date', date)
      .eq('session', session)
      .maybeSingle()
    if (selectError) return { ok: false, step: 'select', error: selectError }
    attData = data as AttendanceRow | null
  }

  if (!attData) {
    const { data: inserted, error: insertError } = await db
      .from('attendance')
      .insert({
        gym_id: gymId,
        member_id: memberId,
        date,
        session,
        created_at: at.toISOString(),
        ...(source ? { source } : {}),
      })
      .select('id')
      .single()
    if (insertError?.code === '23505') {
      // Two kiosks at the same instant: the other one just checked them in, which is what was asked.
      const { data: other } = await db
        .from('attendance')
        .select('id, created_at')
        .eq('gym_id', gymId)
        .eq('member_id', memberId)
        .eq('date', date)
        .eq('session', session)
        .maybeSingle()
      if (other) return { ok: true, action: 'already_in', attendanceId: other.id, checkInTime: other.created_at, checkOutTime: null }
    }
    if (insertError) return { ok: false, step: 'insert', error: insertError }
    return { ok: true, action: 'check_in', attendanceId: inserted?.id ?? null, checkInTime: at.toISOString(), checkOutTime: null }
  }

  if (!attData.check_out_time) {
    // abs: a check-in from a device whose clock runs ahead must not lock the member in until that time.
    if (Math.abs(at.getTime() - new Date(attData.created_at).getTime()) < minStayMs) {
      return { ok: true, action: 'already_in', attendanceId: attData.id, checkInTime: attData.created_at, checkOutTime: null }
    }
    const { error: updateError } = await db
      .from('attendance')
      .update({ check_out_time: at.toISOString() })
      .eq('id', attData.id)
    if (updateError) return { ok: false, step: 'update', error: updateError }
    return { ok: true, action: 'check_out', attendanceId: attData.id, checkInTime: attData.created_at, checkOutTime: at.toISOString() }
  }

  return { ok: true, action: 'already_out', attendanceId: attData.id, checkInTime: attData.created_at, checkOutTime: attData.check_out_time }
}
