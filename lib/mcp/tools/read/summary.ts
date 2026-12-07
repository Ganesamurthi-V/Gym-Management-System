import type { McpToolDef } from '@/lib/mcp/types'
import { money } from '@/lib/mcp/redact'
import { READ_ANNOTATIONS, addDays, istToday, queryFailed } from './shared'
import { collectedBetween, monthRange } from './revenue'

const shape = {}

/** Same RPC as the owner dashboard, so the numbers match what the owner sees on screen. */
export const gymSummary: McpToolDef<typeof shape> = {
  name: 'gym_summary',
  title: 'Gym summary',
  description:
    "Headline numbers for the owner's gym right now: active members, memberships expiring in the next 7 days, expired members, total pending dues, today's check-ins and money collected today and this month (INR, IST dates).",
  inputSchema: shape,
  annotations: READ_ANNOTATIONS,
  async handler(_args, ctx) {
    const today = istToday()
    const month = monthRange(today)
    const [dash, monthCollected, todayCollected] = await Promise.all([
      ctx.supabase.rpc('get_gym_dashboard', { p_gym_id: ctx.gym.id, p_today: today }),
      collectedBetween(ctx, month.from, month.toExclusive),
      collectedBetween(ctx, today, addDays(today, 1)),
    ])
    if (dash.error) return queryFailed(ctx, 'the gym summary', dash.error)
    if (!monthCollected.ok) return monthCollected.result
    if (!todayCollected.ok) return todayCollected.result
    const s = (dash.data as { stats?: Record<string, number> } | null)?.stats
    if (!s) return queryFailed(ctx, 'the gym summary', 'unexpected dashboard shape')
    return {
      ok: true,
      data: {
        gym: ctx.gym.name,
        as_of_ist: today,
        active_members: s.total_active,
        expiring_within_7_days: s.expiring_this_week,
        expired_members: s.expired_count,
        pending_dues: money(s.total_dues),
        checkins_today: s.today_attendance,
        collected_today: money(todayCollected.total),
        collected_this_month: money(monthCollected.total),
      },
    }
  },
}
