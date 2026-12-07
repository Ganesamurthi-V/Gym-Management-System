import type { McpContext, McpToolResult } from '@/lib/mcp/types'

/** Preview tools change nothing; confirm tools do (and reminders / payments cannot be undone). */
export const PREVIEW_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const CONFIRM_HINT =
  'Show the summary to the gym owner and call the matching confirm tool only after they explicitly agree. '

export type WriteMember = { id: string; name: string; member_number: number | null; phone: string | null; pending_amount: number | null }

const MEMBER_COLUMNS = 'id, name, member_number, phone, pending_amount'

/** A member of ctx.gym by GF id ("GF0012", "12") or uuid. Phone is selected for validation only; never output it. */
export async function findMember(
  ctx: McpContext,
  ref: string,
): Promise<{ ok: true; member: WriteMember } | { ok: false; result: McpToolResult }> {
  const s = ref.trim()
  let q = ctx.supabase.from('members').select(MEMBER_COLUMNS).eq('gym_id', ctx.gym.id)
  if (UUID_RE.test(s)) q = q.eq('id', s.toLowerCase())
  else {
    const m = /^(?:GF)?(\d{1,9})$/i.exec(s)
    if (!m) return { ok: false, result: { ok: false, code: 'INVALID_MEMBER', message: 'Give a member id like GF0012 or a member uuid.' } }
    q = q.eq('member_number', Number(m[1]))
  }
  const { data, error } = await q.maybeSingle()
  if (error) {
    ctx.log.error('mcp member lookup failed', error)
    return { ok: false, result: { ok: false, code: 'QUERY_FAILED', message: 'Could not load the member from GymFlow. Please try again in a minute.' } }
  }
  if (!data) return { ok: false, result: { ok: false, code: 'NOT_FOUND', message: 'No member with that id in this gym.' } }
  return { ok: true, member: data as WriteMember }
}

export function validPhone(phone: string | null | undefined): boolean {
  return !!phone && phone.replace(/\D/g, '').length >= 10
}
