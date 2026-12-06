import { z } from 'zod'
import type { McpToolDef } from '@/lib/mcp/types'
import { formatMemberId } from '@/types'
import { READ_ANNOTATIONS, isoDate, istToday, parseMemberRef, queryFailed } from './shared'

const shape = {
  date: isoDate.optional().describe('IST date, YYYY-MM-DD. Defaults to today (IST). Ignored when member is given.'),
  member: z.string().trim().min(1).max(40).optional().describe("A GF member id: returns that member's most recent attendance days instead."),
}

export const attendanceReport: McpToolDef<typeof shape> = {
  name: 'attendance_report',
  title: 'Attendance report',
  description:
    'Who checked in on a given IST day (count and up to 100 names with session and time), or, with a member id, that member\'s last 30 attendance days.',
  inputSchema: shape,
  annotations: READ_ANNOTATIONS,
  async handler({ date, member }, ctx) {
    if (member) {
      const ref = parseMemberRef(member)
      if (!ref) return { ok: false, code: 'INVALID_MEMBER', message: 'Use a member id like GF0012.' }
      const base = ctx.supabase.from('members').select('id, member_number, name').eq('gym_id', ctx.gym.id)
      const found = await (ref.kind === 'number' ? base.eq('member_number', ref.n) : base.eq('id', ref.id)).maybeSingle()
      if (found.error) return queryFailed(ctx, 'the member', found.error)
      if (!found.data) return { ok: false, code: 'NOT_FOUND', message: 'No member with that id in this gym.' }
      const { data, error } = await ctx.supabase
        .from('attendance').select('date, session')
        .eq('gym_id', ctx.gym.id).eq('member_id', found.data.id)
        .order('date', { ascending: false }).limit(30)
      if (error) return queryFailed(ctx, 'attendance', error)
      return {
        ok: true,
        data: {
          member_id: formatMemberId(found.data.member_number),
          name: found.data.name,
          days: (data ?? []).map(r => ({ date: r.date, session: r.session })),
        },
      }
    }

    const day = date ?? istToday()
    const { data, error, count } = await ctx.supabase
      .from('attendance')
      .select('session, created_at, check_out_time, member:members!fk_attendance_member_same_gym(member_number, name)', { count: 'exact' })
      .eq('gym_id', ctx.gym.id).eq('date', day)
      .order('created_at', { ascending: true }).limit(100)
    if (error) return queryFailed(ctx, 'attendance', error)
    const rows = (data ?? []) as unknown as Array<{ session: string; created_at: string; check_out_time: string | null; member: { member_number: number; name: string } | null }>
    return {
      ok: true,
      data: {
        date: day,
        check_ins: count ?? rows.length,
        shown: rows.length,
        entries: rows.map(r => ({
          member_id: formatMemberId(r.member?.member_number ?? null),
          name: r.member?.name ?? '',
          session: r.session,
          checked_in_at_ist: istTime(r.created_at),
          checked_out: r.check_out_time !== null,
        })),
      },
    }
  },
}

/** "HH:MM" wall-clock in IST for a timestamptz. */
function istTime(ts: string): string {
  return new Date(Date.parse(ts) + 330 * 60_000).toISOString().slice(11, 16)
}
