import { z } from 'zod'
import type { McpContext, McpToolDef, McpToolResult } from '@/lib/mcp/types'
import { createPreview, consumePreview } from '@/lib/mcp/previews'
import { getGymWhatsAppState } from '@/lib/whatsapp/gymGate'
import { sendWhatsAppTemplate } from '@/lib/whatsapp/sender'
import { formatMemberId } from '@/types'
import { formatCurrency } from '@/lib/utils'
import { CONFIRM_HINT, PREVIEW_ANNOTATIONS, findMember, validPhone } from './shared'

// The template the owner console's manual "payment due" send uses (app/api/whatsapp/send): memberName, dueAmount.
const TEMPLATE = 'payment_due_reminder'
const ACTION = 'payment_reminder'

// Each reminder uses one of Meta's 250 unique customers / 24 h on the shared number, so a prompt-injected
// or runaway assistant must not be able to burn the quota for every gym.
const HOURLY_LIMIT = 20
const HOUR_MS = 60 * 60_000
const COOLDOWN_MS = 24 * HOUR_MS

type Counted = { ok: true; count: number } | { ok: false }

/** Counts this gym's used reminder previews since `sinceMs` ago, optionally for one member, never the preview being confirmed. */
async function countUsed(ctx: McpContext, sinceMs: number, opts: { memberId?: string; excludeId?: string } = {}): Promise<Counted> {
  let q = ctx.supabase
    .from('ai_action_previews')
    .select('id', { count: 'exact', head: true })
    .eq('gym_id', ctx.gym.id)
    .eq('action', ACTION)
    .gte('used_at', new Date(Date.now() - sinceMs).toISOString())
  if (opts.memberId) q = q.eq('args->>member_id', opts.memberId)
  if (opts.excludeId) q = q.neq('id', opts.excludeId)
  const { count, error } = await q
  if (error) {
    ctx.log.error('mcp reminder limit check failed', error)
    return { ok: false }
  }
  return { ok: true, count: count ?? 0 }
}

const RECENT_MESSAGE = 'This member was already sent a payment reminder from the AI assistant in the last 24 hours.'
const CHECK_FAILED: McpToolResult = { ok: false, code: 'PREVIEW_FAILED', message: 'Could not check recent reminders for this member. Nothing was sent. Please try again in a minute.' }

const previewShape = { member: z.string().min(1).max(64).describe('Member id like GF0012, or the member uuid') }
const confirmShape = { preview_id: z.string().uuid() }

export const previewPaymentReminder: McpToolDef<typeof previewShape> = {
  name: 'preview_payment_reminder',
  title: 'Preview a payment reminder',
  description:
    'Prepare a WhatsApp payment-due reminder for ONE member and show what would be sent. Nothing is sent yet. ' +
    CONFIRM_HINT + 'Then call confirm_payment_reminder with the preview_id.',
  inputSchema: previewShape,
  annotations: PREVIEW_ANNOTATIONS,
  async handler({ member }, ctx) {
    const found = await findMember(ctx, member)
    if (!found.ok) return found.result
    const m = found.member
    const pending = m.pending_amount ?? 0
    if (pending <= 0) return { ok: false, code: 'NOTHING_DUE', message: 'This member has no pending amount.' }
    if (!validPhone(m.phone)) return { ok: false, code: 'NO_PHONE', message: 'This member has no phone number on file.' }
    const state = await getGymWhatsAppState(ctx.gym.id, undefined, m.id)
    if (state !== 'enabled') {
      return { ok: false, code: 'WHATSAPP_DISABLED', message: 'WhatsApp messaging is not available for this gym right now.' }
    }
    // Tell the owner early; confirm enforces it again.
    const recent = await countUsed(ctx, COOLDOWN_MS, { memberId: m.id })
    if (!recent.ok) return CHECK_FAILED
    if (recent.count > 0) return { ok: false, code: 'RECENTLY_REMINDED', message: RECENT_MESSAGE }

    const summary = {
      member_name: m.name,
      member_id: formatMemberId(m.member_number),
      pending_amount: formatCurrency(pending),
      template: TEMPLATE,
      note: 'A WhatsApp message will be sent to this member.',
    }
    const created = await createPreview(ctx, ACTION, { member_id: m.id, expected_pending: pending }, summary)
    return created.ok ? { ok: true, data: created } : created
  },
}

export const confirmPaymentReminder: McpToolDef<typeof confirmShape> = {
  name: 'confirm_payment_reminder',
  title: 'Send the previewed payment reminder',
  description:
    'Send the WhatsApp payment reminder prepared by preview_payment_reminder. Sends a real message to a member and cannot be undone. ' +
    'Call only after the owner explicitly agreed to the previewed summary.',
  inputSchema: confirmShape,
  // openWorldHint: this sends a WhatsApp message to a person outside the owner's account; every other tool only reads/writes the owner's own GymFlow data.
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  async handler({ preview_id }, ctx) {
    const consumed = await consumePreview(ctx, preview_id, ACTION)
    if (!consumed.ok) return consumed
    const { member_id, expected_pending } = consumed.args as { member_id: string; expected_pending: number }

    // The preview is already consumed (used_at set), so every count excludes it. Fail closed on errors.
    const hourly = await countUsed(ctx, HOUR_MS, { excludeId: preview_id })
    if (!hourly.ok) return CHECK_FAILED
    if (hourly.count >= HOURLY_LIMIT) {
      return { ok: false, code: 'REMINDER_LIMIT', message: 'You have sent many reminders from the AI assistant in the last hour. Please wait and try again.' }
    }
    const recent = await countUsed(ctx, COOLDOWN_MS, { memberId: member_id, excludeId: preview_id })
    if (!recent.ok) return CHECK_FAILED
    if (recent.count > 0) return { ok: false, code: 'RECENTLY_REMINDED', message: RECENT_MESSAGE }

    // Re-read: the balance or phone may have changed in the minutes since the preview.
    const found = await findMember(ctx, member_id)
    if (!found.ok) return found.result
    const m = found.member
    const pending = m.pending_amount ?? 0
    if (pending <= 0) return { ok: false, code: 'NOTHING_DUE', message: 'This member no longer has a pending amount. Nothing was sent.' }
    if (pending !== expected_pending) {
      return { ok: false, code: 'DUE_CHANGED', message: 'The pending amount changed since the preview. Nothing was sent. Create a new preview.' }
    }
    if (!validPhone(m.phone)) return { ok: false, code: 'NO_PHONE', message: 'This member has no phone number on file.' }

    // Same context the owner console's send route builds; gymId is the server-resolved gym.
    const result = await sendWhatsAppTemplate(TEMPLATE, {
      phone: m.phone as string,
      memberName: m.name,
      gymName: ctx.gym.name,
      dueAmount: pending,
      memberId: formatMemberId(m.member_number),
      gymId: ctx.gym.id,
      memberRowId: m.id,
    })

    const who = { member_name: m.name, member_id: formatMemberId(m.member_number) }
    if (result.deferred) {
      return { ok: true, data: { status: 'deferred', ...who, message: 'WhatsApp has reached its daily limit of new recipients. The reminder was not sent; try again tomorrow.' } }
    }
    if (!result.success) {
      ctx.log.warn('mcp payment reminder not sent', { skipped: result.skipped })
      return result.skipped
        ? { ok: false, code: 'WHATSAPP_DISABLED', message: 'WhatsApp messaging is not available for this gym right now.' }
        : { ok: false, code: 'SEND_FAILED', message: 'The WhatsApp payment reminder could not be sent. Please try again in a minute.' }
    }
    return { ok: true, data: { status: 'sent', ...who, message: 'Payment reminder sent.' } }
  },
}
