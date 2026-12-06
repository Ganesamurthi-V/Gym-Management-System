import type { McpToolDef } from '@/lib/mcp/types'
import { gymSummary } from './summary'
import { revenueReport } from './revenue'
import { listExpiringMemberships, listPendingDues, searchMembers, getMember } from './members'
import { attendanceReport } from './attendance'
import { leaderboard } from './leaderboard'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- heterogeneous zod shapes in one list
export const READ_TOOLS: McpToolDef<any>[] = [
  gymSummary, revenueReport, listExpiringMemberships, listPendingDues, searchMembers, getMember, attendanceReport, leaderboard,
]
