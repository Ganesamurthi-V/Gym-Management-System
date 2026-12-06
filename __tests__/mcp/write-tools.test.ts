import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))

const h = vi.hoisted(() => ({
  consume: vi.fn(), create: vi.fn(), send: vi.fn(), state: vi.fn(), toggle: vi.fn(), collect: vi.fn(),
}))
vi.mock('@/lib/mcp/previews', () => ({
  createPreview: (...a: unknown[]) => h.create(...a),
  consumePreview: (...a: unknown[]) => h.consume(...a),
}))
vi.mock('@/lib/whatsapp/sender', () => ({ sendWhatsAppTemplate: (...a: unknown[]) => h.send(...a) }))
vi.mock('@/lib/whatsapp/gymGate', () => ({ getGymWhatsAppState: (...a: unknown[]) => h.state(...a) }))
vi.mock('@/lib/attendance/toggle', () => ({ toggleAttendance: (...a: unknown[]) => h.toggle(...a) }))
vi.mock('@/lib/dues/collectDue', () => ({ collectDue: (...a: unknown[]) => h.collect(...a) }))
vi.mock('@/lib/cache', () => ({ deleteCache: async () => {} }))
vi.mock('@/lib/push/leaderboardEvents', () => ({ scheduleLeaderboardPush: () => {} }))

import { z } from 'zod'
import { WRITE_TOOLS } from '@/lib/mcp/tools/write'
import { previewPaymentReminder, confirmPaymentReminder } from '@/lib/mcp/tools/write/paymentReminder'
import { previewCheckIn, confirmCheckIn } from '@/lib/mcp/tools/write/checkIn'
import { previewMarkDuePaid, confirmMarkDuePaid } from '@/lib/mcp/tools/write/markDuePaid'

const PHONE = '919876543210'
const MEMBER = { id: '11111111-1111-4111-8111-111111111111', name: 'Asha K', member_number: 12, phone: PHONE, pending_amount: 1500 }

/** Answers members and attendance reads; records the gym filter used. */
function ctxWith(member: any = MEMBER, attendance: any = null, previewCounts: Array<{ count?: number; error?: unknown }> = []) {
  const gymFilters: string[] = []
  const previewQueries: Array<Array<[string, unknown]>> = []
  const counts = [...previewCounts]
  const supabase = {
    from: (t: string) => {
      if (t === 'ai_action_previews') {
        const filters: Array<[string, unknown]> = []
        previewQueries.push(filters)
        const pq: any = new Proxy({}, {
          get: (_x, prop: string) => {
            if (prop === 'then') return (res: any) => res({ count: 0, error: null, ...(counts.shift() ?? {}) })
            return (...a: unknown[]) => { filters.push([prop, ...a] as any); return pq }
          },
        })
        return pq
      }
      const q: any = {
        select: () => q,
        eq: (c: string, v: string) => { if (c === 'gym_id') gymFilters.push(v); return q },
        maybeSingle: async () => ({ data: t === 'members' ? member : attendance, error: null }),
      }
      return q
    },
  }
  return { gymFilters, previewQueries, ctx: { userId: 'u1', clientId: 'c', gym: { id: 'g1', name: 'Iron Gym' }, supabase, log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } } as any }
}
const okCreate = (_c: unknown, action: string, args: unknown, summary: unknown) =>
  ({ ok: true, preview_id: 'pid', expires_at: 'x', summary, _action: action, _args: args })

beforeEach(() => {
  Object.values(h).forEach(f => f.mockReset())
  h.create.mockImplementation(async (...a: any[]) => okCreate(a[0], a[1], a[2], a[3]))
  h.state.mockResolvedValue('enabled')
})

describe('tool registry', () => {
  it('exports 3 pairs with the right hints; confirm inputs are only preview_id', () => {
    expect(WRITE_TOOLS.map(t => t.name)).toEqual([
      'preview_payment_reminder', 'confirm_payment_reminder', 'preview_check_in', 'confirm_check_in', 'preview_mark_due_paid', 'confirm_mark_due_paid',
    ])
    for (const t of WRITE_TOOLS) {
      if (t.name.startsWith('preview_')) expect(t.annotations).toEqual({ readOnlyHint: true, destructiveHint: false, openWorldHint: false })
      else {
        expect(t.annotations.readOnlyHint).toBe(false)
        expect(Object.keys(t.inputSchema)).toEqual(['preview_id'])
        // A strict object rejects anything the model adds besides preview_id.
        expect(z.object(t.inputSchema).strict().safeParse({ preview_id: '11111111-1111-4111-8111-111111111111', member_id: 'x' }).success).toBe(false)
      }
    }
    expect(WRITE_TOOLS.find(t => t.name === 'confirm_check_in')!.annotations.destructiveHint).toBe(false)
  })
})

describe('payment reminder', () => {
  it('preview refuses with no due, no phone, or WhatsApp off', async () => {
    expect(await previewPaymentReminder.handler({ member: 'GF0012' }, ctxWith({ ...MEMBER, pending_amount: 0 }).ctx)).toMatchObject({ code: 'NOTHING_DUE' })
    expect(await previewPaymentReminder.handler({ member: 'GF0012' }, ctxWith({ ...MEMBER, phone: null }).ctx)).toMatchObject({ code: 'NO_PHONE' })
    h.state.mockResolvedValue('disabled')
    expect(await previewPaymentReminder.handler({ member: 'GF0012' }, ctxWith().ctx)).toMatchObject({ code: 'WHATSAPP_DISABLED' })
    expect(h.create).not.toHaveBeenCalled()
  })

  it('preview scopes by gym, names the template and never contains the phone', async () => {
    const { ctx, gymFilters } = ctxWith()
    const r = await previewPaymentReminder.handler({ member: 'GF0012' }, ctx)
    expect(gymFilters).toEqual(['g1'])
    expect(JSON.stringify(r)).not.toContain(PHONE)
    expect(JSON.stringify(r)).toContain('payment_due_reminder')
    expect(JSON.stringify(r)).toContain('GF0012')
  })

  it('confirm sends the stored member with ctx gym id; extras from the model are ignored', async () => {
    h.consume.mockResolvedValue({ ok: true, args: { member_id: MEMBER.id, expected_pending: 1500 } })
    h.send.mockResolvedValue({ success: true, messageId: 'm' })
    const { ctx } = ctxWith()
    const r = await confirmPaymentReminder.handler({ preview_id: 'pid', member_id: 'evil', phone: '1' } as any, ctx)
    expect(r).toMatchObject({ ok: true, data: { status: 'sent' } })
    expect(h.send).toHaveBeenCalledWith('payment_due_reminder', expect.objectContaining({ gymId: 'g1', memberRowId: MEMBER.id, dueAmount: 1500 }))
    expect(JSON.stringify(r)).not.toContain(PHONE)
  })

  it('confirm: deferred is ok, due cleared or changed refuses without sending', async () => {
    h.consume.mockResolvedValue({ ok: true, args: { member_id: MEMBER.id, expected_pending: 1500 } })
    h.send.mockResolvedValue({ success: false, deferred: true, error: 'limit' })
    expect(await confirmPaymentReminder.handler({ preview_id: 'pid' }, ctxWith().ctx)).toMatchObject({ ok: true, data: { status: 'deferred' } })
    h.send.mockClear()
    expect(await confirmPaymentReminder.handler({ preview_id: 'pid' }, ctxWith({ ...MEMBER, pending_amount: 0 }).ctx)).toMatchObject({ ok: false, code: 'NOTHING_DUE' })
    expect(await confirmPaymentReminder.handler({ preview_id: 'pid' }, ctxWith({ ...MEMBER, pending_amount: 900 }).ctx)).toMatchObject({ ok: false, code: 'DUE_CHANGED' })
    expect(h.send).not.toHaveBeenCalled()
  })

  it('preview refuses a member reminded in the last 24 hours', async () => {
    const { ctx, previewQueries } = ctxWith(MEMBER, null, [{ count: 1 }])
    expect(await previewPaymentReminder.handler({ member: 'GF0012' }, ctx)).toMatchObject({ ok: false, code: 'RECENTLY_REMINDED' })
    expect(previewQueries[0]).toContainEqual(['eq', 'gym_id', 'g1'])
    expect(previewQueries[0]).toContainEqual(['eq', 'args->>member_id', MEMBER.id])
    expect(h.create).not.toHaveBeenCalled()
    expect(await previewPaymentReminder.handler({ member: 'GF0012' }, ctxWith(MEMBER, null, [{ error: { message: 'x' } }]).ctx)).toMatchObject({ ok: false })
  })

  it('confirm refuses at 20 reminders in the last hour and sends nothing', async () => {
    h.consume.mockResolvedValue({ ok: true, args: { member_id: MEMBER.id, expected_pending: 1500 } })
    const { ctx, previewQueries } = ctxWith(MEMBER, null, [{ count: 20 }])
    expect(await confirmPaymentReminder.handler({ preview_id: 'pid' }, ctx)).toMatchObject({ ok: false, code: 'REMINDER_LIMIT' })
    expect(previewQueries[0]).toContainEqual(['eq', 'gym_id', 'g1'])
    expect(previewQueries[0]).toContainEqual(['neq', 'id', 'pid'])
    expect(h.send).not.toHaveBeenCalled()
  })

  it('confirm allows 19 in the hour but refuses the same member within 24 hours', async () => {
    h.consume.mockResolvedValue({ ok: true, args: { member_id: MEMBER.id, expected_pending: 1500 } })
    h.send.mockResolvedValue({ success: true, messageId: 'm' })
    expect(await confirmPaymentReminder.handler({ preview_id: 'pid' }, ctxWith(MEMBER, null, [{ count: 19 }, { count: 0 }]).ctx)).toMatchObject({ ok: true })
    h.send.mockClear()
    const { ctx, previewQueries } = ctxWith(MEMBER, null, [{ count: 0 }, { count: 1 }])
    expect(await confirmPaymentReminder.handler({ preview_id: 'pid' }, ctx)).toMatchObject({ ok: false, code: 'RECENTLY_REMINDED' })
    expect(previewQueries[1]).toContainEqual(['eq', 'args->>member_id', MEMBER.id])
    expect(h.send).not.toHaveBeenCalled()
  })

  it('confirm fails closed when the limit check errors', async () => {
    h.consume.mockResolvedValue({ ok: true, args: { member_id: MEMBER.id, expected_pending: 1500 } })
    const r = await confirmPaymentReminder.handler({ preview_id: 'pid' }, ctxWith(MEMBER, null, [{ error: { message: 'x' } }]).ctx)
    expect(r).toMatchObject({ ok: false })
    expect(h.send).not.toHaveBeenCalled()
  })

  it('confirm returns the preview error for a used preview and sends nothing', async () => {
    h.consume.mockResolvedValue({ ok: false, code: 'PREVIEW_INVALID', message: 'm' })
    expect(await confirmPaymentReminder.handler({ preview_id: 'pid' }, ctxWith().ctx)).toMatchObject({ code: 'PREVIEW_INVALID' })
    expect(h.send).not.toHaveBeenCalled()
  })
})

describe('check-in', () => {
  it('preview says check in / check out / refuses when already out; no phone', async () => {
    const a = await previewCheckIn.handler({ member: 'GF0012', session: 'morning' }, ctxWith().ctx)
    expect(JSON.stringify(a)).toContain('check in')
    expect(JSON.stringify(a)).not.toContain(PHONE)
    const b = await previewCheckIn.handler({ member: 'GF0012', session: 'morning' }, ctxWith(MEMBER, { id: 'a', check_out_time: null }).ctx)
    expect(JSON.stringify(b)).toContain('check out')
    const c = await previewCheckIn.handler({ member: 'GF0012', session: 'morning' }, ctxWith(MEMBER, { id: 'a', check_out_time: 't' }).ctx)
    expect(c).toMatchObject({ ok: false, code: 'ALREADY_CHECKED_OUT' })
  })

  it('confirm refuses when the outcome changed since the preview, without toggling', async () => {
    h.consume.mockResolvedValue({ ok: true, args: { member_id: MEMBER.id, date: '2026-12-06', session: 'morning', expected: 'check_in' } })
    const r = await confirmCheckIn.handler({ preview_id: 'pid' }, ctxWith(MEMBER, { id: 'a', check_out_time: null }).ctx)
    expect(r).toMatchObject({ ok: false, code: 'STATE_CHANGED' })
    expect(h.toggle).not.toHaveBeenCalled()
  })

  it('confirm toggles with the stored args', async () => {
    h.consume.mockResolvedValue({ ok: true, args: { member_id: MEMBER.id, date: '2026-12-06', session: 'morning', expected: 'check_in' } })
    h.toggle.mockResolvedValue({ ok: true, action: 'check_in', attendanceId: 'a', checkInTime: 't', checkOutTime: null })
    const r = await confirmCheckIn.handler({ preview_id: 'pid' }, ctxWith().ctx)
    expect(r).toMatchObject({ ok: true, data: { status: 'check_in' } })
    expect(h.toggle).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ gymId: 'g1', memberId: MEMBER.id, date: '2026-12-06', session: 'morning' }))
  })
})

describe('mark due paid', () => {
  it('preview defaults to the full pending amount and refuses more than pending', async () => {
    const full = await previewMarkDuePaid.handler({ member: 'GF0012', method: 'cash' }, ctxWith().ctx)
    expect(h.create).toHaveBeenCalledWith(expect.anything(), 'mark_due_paid', { member_id: MEMBER.id, amount: 1500, method: 'cash' }, expect.anything())
    expect(JSON.stringify(full)).not.toContain(PHONE)
    expect(await previewMarkDuePaid.handler({ member: 'GF0012', amount: 1600, method: 'upi' }, ctxWith().ctx)).toMatchObject({ code: 'AMOUNT_EXCEEDS_DUE' })
    expect(await previewMarkDuePaid.handler({ member: 'GF0012', amount: 10.123, method: 'upi' }, ctxWith().ctx)).toMatchObject({ code: 'INVALID_AMOUNT' })
    expect(await previewMarkDuePaid.handler({ member: 'GF0012', method: 'cash' }, ctxWith({ ...MEMBER, pending_amount: 0 }).ctx)).toMatchObject({ code: 'NOTHING_DUE' })
  })

  it('input schema requires whole rupees', () => {
    const schema = z.object(previewMarkDuePaid.inputSchema)
    expect(schema.safeParse({ member: 'GF0012', amount: 10.5, method: 'cash' }).success).toBe(false)
    expect(schema.safeParse({ member: 'GF0012', amount: 10, method: 'cash' }).success).toBe(true)
  })

  it('confirm collects the stored amount and method in this gym', async () => {
    h.consume.mockResolvedValue({ ok: true, args: { member_id: MEMBER.id, amount: 500, method: 'upi' } })
    h.collect.mockResolvedValue({ ok: true, collected: 500, newPending: 1000 })
    const r = await confirmMarkDuePaid.handler({ preview_id: 'pid', amount: 99999 } as any, ctxWith().ctx)
    expect(r).toMatchObject({ ok: true, data: { status: 'recorded' } })
    expect(h.collect).toHaveBeenCalledWith(expect.anything(), { gymId: 'g1', memberId: MEMBER.id, amount: 500, paymentMode: 'upi' }, expect.anything())
  })

  it('confirm re-checks: a balance that dropped below the amount is refused', async () => {
    h.consume.mockResolvedValue({ ok: true, args: { member_id: MEMBER.id, amount: 500, method: 'cash' } })
    h.collect.mockResolvedValue({ ok: false, code: 'AMOUNT_EXCEEDS_DUE', pending: 200 })
    expect(await confirmMarkDuePaid.handler({ preview_id: 'pid' }, ctxWith().ctx)).toMatchObject({ ok: false, code: 'AMOUNT_EXCEEDS_DUE' })
  })
})
