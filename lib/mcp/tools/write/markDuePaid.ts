import { z } from 'zod'
import type { McpToolDef } from '@/lib/mcp/types'
import { createPreview, consumePreview } from '@/lib/mcp/previews'
import { collectDue } from '@/lib/dues/collectDue'
import { formatMemberId } from '@/types'
import { formatCurrency } from '@/lib/utils'
import { CONFIRM_HINT, PREVIEW_ANNOTATIONS, findMember } from './shared'

const ACTION = 'mark_due_paid'
// Same bounds and methods as app/api/dues/collect/route.ts (the route the Dues page uses).
const MAX_AMOUNT = 10_000_000
const METHODS = ['cash', 'upi', 'card'] as const

const previewShape = {
  member: z.string().min(1).max(64).describe('Member id like GF0012, or the member uuid'),
  amount: z.number().int().positive().max(MAX_AMOUNT).optional().describe('Whole rupees collected (no paise); defaults to the full pending amount'),
  method: z.enum(METHODS),
}
const confirmShape = { preview_id: z.string().uuid() }

export const previewMarkDuePaid: McpToolDef<typeof previewShape> = {
  name: 'preview_mark_due_paid',
  title: 'Preview recording a due payment',
  description:
    'Prepare to record that ONE member paid some or all of their pending dues (INR). Nothing is recorded yet. ' +
    CONFIRM_HINT + 'Then call confirm_mark_due_paid with the preview_id.',
  inputSchema: previewShape,
  annotations: PREVIEW_ANNOTATIONS,
  async handler({ member, amount, method }, ctx) {
    const found = await findMember(ctx, member)
    if (!found.ok) return found.result
    const m = found.member
    const pending = m.pending_amount ?? 0
    if (pending <= 0) return { ok: false, code: 'NOTHING_DUE', message: 'This member has no pending amount.' }
    const pay = amount ?? pending
    // members.pending_amount is an INTEGER; the schema already says int, this guards direct handler calls.
    if (!Number.isInteger(pay)) return { ok: false, code: 'INVALID_AMOUNT', message: 'Amount must be in whole rupees.' }
    if (pay > pending) {
      return { ok: false, code: 'AMOUNT_EXCEEDS_DUE', message: `The amount is more than the pending ${formatCurrency(pending)}.` }
    }

    const summary = {
      member_name: m.name,
      member_id: formatMemberId(m.member_number),
      amount: formatCurrency(pay),
      method,
      pending_before: formatCurrency(pending),
      pending_after: formatCurrency(pending - pay),
    }
    const created = await createPreview(ctx, ACTION, { member_id: m.id, amount: pay, method }, summary)
    return created.ok ? { ok: true, data: created } : created
  },
}

export const confirmMarkDuePaid: McpToolDef<typeof confirmShape> = {
  name: 'confirm_mark_due_paid',
  title: 'Record the previewed due payment',
  description:
    'Record the payment prepared by preview_mark_due_paid: reduces the member\'s pending dues and adds a payment entry. ' +
    'Call only after the owner explicitly agreed to the previewed summary.',
  inputSchema: confirmShape,
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  async handler({ preview_id }, ctx) {
    const consumed = await consumePreview(ctx, preview_id, ACTION)
    if (!consumed.ok) return consumed
    const { member_id, amount, method } = consumed.args as { member_id: string; amount: number; method: (typeof METHODS)[number] }

    // collectDue re-reads the balance, so a due that changed in the meantime is caught here.
    const result = await collectDue(ctx.supabase, { gymId: ctx.gym.id, memberId: member_id, amount, paymentMode: method }, ctx.log)
    if (!result.ok) {
      switch (result.code) {
        case 'NOT_FOUND': return { ok: false, code: 'NOT_FOUND', message: 'Member not found in this gym.' }
        case 'NOTHING_DUE': return { ok: false, code: 'NOTHING_DUE', message: 'This member no longer has a pending amount. Nothing was recorded.' }
        case 'AMOUNT_EXCEEDS_DUE': return { ok: false, code: 'AMOUNT_EXCEEDS_DUE', message: `The pending amount is now only ${formatCurrency(result.pending ?? 0)}. Nothing was recorded. Create a new preview.` }
        case 'CONFLICT': return { ok: false, code: 'CONFLICT', message: 'The balance changed while recording. Nothing was recorded. Create a new preview.' }
        default: return { ok: false, code: 'DATABASE_ERROR', message: 'Could not record the due payment. Nothing was saved. Please try again in a minute.' }
      }
    }
    return {
      ok: true,
      data: { status: 'recorded', collected: formatCurrency(result.collected), method, pending_after: formatCurrency(result.newPending) },
    }
  },
}
