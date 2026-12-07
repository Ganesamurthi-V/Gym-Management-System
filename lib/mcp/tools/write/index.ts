import type { McpToolDef } from '@/lib/mcp/types'
import { previewPaymentReminder, confirmPaymentReminder } from './paymentReminder'
import { previewCheckIn, confirmCheckIn } from './checkIn'
import { previewMarkDuePaid, confirmMarkDuePaid } from './markDuePaid'

/** Every write goes through a preview tool, then a confirm tool that takes only the preview_id. */
export const WRITE_TOOLS: McpToolDef[] = [
  previewPaymentReminder, confirmPaymentReminder,
  previewCheckIn, confirmCheckIn,
  previewMarkDuePaid, confirmMarkDuePaid,
] as unknown as McpToolDef[]
