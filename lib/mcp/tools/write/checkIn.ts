import { z } from 'zod'
import type { McpContext, McpToolDef } from '@/lib/mcp/types'
import { createPreview, consumePreview } from '@/lib/mcp/previews'
import { toggleAttendance } from '@/lib/attendance/toggle'
import { istToday } from '@/lib/gamification/periods'
import { deleteCache } from '@/lib/cache'
import { cacheKeys } from '@/lib/cache-keys'
import { scheduleLeaderboardPush } from '@/lib/push/leaderboardEvents'
import { formatMemberId } from '@/types'
import { CONFIRM_HINT, PREVIEW_ANNOTATIONS, findMember } from './shared'

const ACTION = 'check_in'
type Session = 'morning' | 'evening'
type Outcome = 'check_in' | 'check_out' | 'already_out'

const previewShape = {
  member: z.string().min(1).max(64).describe('Member id like GF0012, or the member uuid'),
  session: z.enum(['morning', 'evening']).optional().describe('Defaults to morning before 2 pm IST, else evening (as the kiosk does)'),
}
const confirmShape = { preview_id: z.string().uuid() }

/** Same rule as the kiosk: evening from 14:00 IST. */
function defaultSession(now = new Date()): Session {
  return new Date(now.getTime() + 330 * 60_000).getUTCHours() >= 14 ? 'evening' : 'morning'
}

/** What the kiosk toggle would do right now for this member, day and session. null = lookup failed. */
async function currentOutcome(ctx: McpContext, memberId: string, date: string, session: Session): Promise<Outcome | null> {
  const { data, error } = await ctx.supabase
    .from('attendance')
    .select('id, check_out_time')
    .eq('gym_id', ctx.gym.id)
    .eq('member_id', memberId)
    .eq('date', date)
    .eq('session', session)
    .maybeSingle()
  if (error) {
    ctx.log.error('mcp attendance lookup failed', error)
    return null
  }
  if (!data) return 'check_in'
  return data.check_out_time ? 'already_out' : 'check_out'
}

export const previewCheckIn: McpToolDef<typeof previewShape> = {
  name: 'preview_check_in',
  title: 'Preview a member check-in / check-out',
  description:
    'Prepare to record attendance for ONE member for today (IST). Works like the kiosk: first scan checks in, second checks out. ' +
    'Nothing is recorded yet. ' + CONFIRM_HINT + 'Then call confirm_check_in with the preview_id.',
  inputSchema: previewShape,
  annotations: PREVIEW_ANNOTATIONS,
  async handler({ member, session }, ctx) {
    const found = await findMember(ctx, member)
    if (!found.ok) return found.result
    const m = found.member
    const sess = session ?? defaultSession()
    const date = istToday()
    const outcome = await currentOutcome(ctx, m.id, date, sess)
    if (!outcome) return { ok: false, code: 'QUERY_FAILED', message: 'Could not load attendance from GymFlow. Please try again in a minute.' }
    if (outcome === 'already_out') {
      return { ok: false, code: 'ALREADY_CHECKED_OUT', message: `${m.name} has already checked in and out for the ${sess} session today.` }
    }

    const summary = {
      member_name: m.name,
      member_id: formatMemberId(m.member_number),
      date,
      session: sess,
      action: outcome === 'check_in' ? 'check in' : 'check out',
    }
    const created = await createPreview(ctx, ACTION, { member_id: m.id, date, session: sess, expected: outcome }, summary)
    return created.ok ? { ok: true, data: created } : created
  },
}

export const confirmCheckIn: McpToolDef<typeof confirmShape> = {
  name: 'confirm_check_in',
  title: 'Record the previewed check-in / check-out',
  description:
    'Record the attendance prepared by preview_check_in. Call only after the owner explicitly agreed to the previewed summary.',
  inputSchema: confirmShape,
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  async handler({ preview_id }, ctx) {
    const consumed = await consumePreview(ctx, preview_id, ACTION)
    if (!consumed.ok) return consumed
    const { member_id, date, session, expected } = consumed.args as { member_id: string; date: string; session: Session; expected: Outcome }

    // The toggle flips on whatever state exists now; refuse if it is not the one the owner approved.
    const outcome = await currentOutcome(ctx, member_id, date, session)
    if (!outcome) return { ok: false, code: 'QUERY_FAILED', message: 'Could not load attendance from GymFlow. Please try again in a minute.' }
    if (outcome !== expected) {
      return { ok: false, code: 'STATE_CHANGED', message: 'This member\'s attendance changed since the preview. Nothing was recorded. Create a new preview.' }
    }

    const found = await findMember(ctx, member_id)
    if (!found.ok) return found.result
    const m = found.member

    const result = await toggleAttendance(ctx.supabase, { gymId: ctx.gym.id, memberId: member_id, date, session, at: new Date() })
    if (!result.ok) {
      ctx.log.error('mcp attendance toggle failed', result.error)
      return { ok: false, code: 'DATABASE_ERROR', message: 'Could not record the check-in or check-out. Nothing was saved. Please try again in a minute.' }
    }

    if (result.action === 'check_in') {
      await deleteCache(cacheKeys.dashboard(ctx.gym.id, istToday()))
      try {
        scheduleLeaderboardPush({ gymId: ctx.gym.id, memberId: member_id, attendanceId: result.attendanceId, date })
      } catch (err) {
        ctx.log.warn('mcp leaderboard push not scheduled', { err: String(err) })
      }
    }
    return {
      ok: true,
      data: {
        status: result.action,
        member_name: m.name,
        member_id: formatMemberId(m.member_number),
        session,
        message: result.action === 'check_in' ? 'Checked in.' : 'Checked out.',
      },
    }
  },
}
