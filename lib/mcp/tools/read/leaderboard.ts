import { z } from 'zod'
import type { McpToolDef } from '@/lib/mcp/types'
import { READ_ANNOTATIONS, queryFailed } from './shared'

const shape = {
  board: z.enum(['week', 'month', 'streak', 'all']).describe('week = days attended in the last 7, month = last 30, streak = current streak, all = all-time XP.'),
  limit: z.number().int().min(1).max(20).default(10),
}

type Row = { display_name: string; rank: number; value: number; xp: number; streak: number; days_last_7: number; days_last_30: number; total_members: number; total_days: number }

/** get_gym_leaderboard derives the gym from the signed-in owner; this tool passes no gym id. */
export const leaderboard: McpToolDef<typeof shape> = {
  name: 'leaderboard',
  title: 'Attendance leaderboard',
  description: "The gym's most consistent members on a rolling board (last 7 days, last 30 days, current streak, or all-time XP).",
  inputSchema: shape,
  annotations: READ_ANNOTATIONS,
  async handler({ board, limit }, ctx) {
    const { data, error } = await ctx.supabase.rpc('get_gym_leaderboard', { p_board: board, p_limit: limit })
    if (error) return queryFailed(ctx, 'the leaderboard', error)
    const rows = (data ?? []) as Row[]
    return {
      ok: true,
      data: {
        board,
        entries: rows.map(r => ({
          rank: r.rank, name: r.display_name, value: r.value, xp: r.xp, streak_days: r.streak,
          days_last_7: r.days_last_7, days_last_30: r.days_last_30,
        })),
      },
    }
  },
}
