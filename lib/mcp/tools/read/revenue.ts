import { z } from 'zod'
import type { McpContext, McpToolDef, McpToolResult } from '@/lib/mcp/types'
import { isImportedMembership } from '@/lib/payments/import-membership'
import { money } from '@/lib/mcp/redact'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { READ_ANNOTATIONS, addDays, istToday, queryFailed } from './shared'

type Mode = 'cash' | 'upi' | 'card'
export type Collected = {
  total: number
  memberships: number
  dues: number
  inventory: number
  by_mode: Record<Mode, number>
  transactions: number
}

/** Month containing `today`: [from, toExclusive) as IST dates. */
export function monthRange(today: string) {
  const from = `${today.slice(0, 7)}-01`
  const d = new Date(`${from}T00:00:00Z`)
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10)
  return { from, toExclusive: next }
}

/**
 * Money collected in [from, toExclusive) IST days, by the Payments page rule (same as get_gym_reports):
 * membership fee + admission fee minus the part left unpaid, dues collected later, inventory sales.
 * Rows are bounded by IST midnights, not UTC, so a 1 am payment lands on the right day.
 */
export async function collectedBetween(
  ctx: McpContext,
  from: string,
  toExclusive: string,
): Promise<{ ok: true } & Collected | { ok: false; result: McpToolResult }> {
  const lo = `${from}T00:00:00+05:30`
  const hi = `${toExclusive}T00:00:00+05:30`
  let ms: unknown[]
  let dp: Array<{ amount: number; payment_mode: string }>
  let inv: Array<{ total_price: number; payment_mode: string }>
  try {
    ;[ms, dp, inv] = await Promise.all([
      fetchAllRows((f, t) => ctx.supabase
        .from('memberships')
        .select('amount, admission_fee, due_amount, payment_mode, created_at, start_date, member:members!fk_memberships_member_same_gym(is_imported)')
        .eq('gym_id', ctx.gym.id).gte('created_at', lo).lt('created_at', hi).order('id').range(f, t)),
      fetchAllRows<{ amount: number; payment_mode: string }>((f, t) => ctx.supabase
        .from('due_payments').select('amount, payment_mode')
        .eq('gym_id', ctx.gym.id).gte('created_at', lo).lt('created_at', hi).order('id').range(f, t)),
      fetchAllRows<{ total_price: number; payment_mode: string }>((f, t) => ctx.supabase
        .from('inventory_sales').select('total_price, payment_mode')
        .eq('gym_id', ctx.gym.id).gte('sold_at', lo).lt('sold_at', hi).order('id').range(f, t)),
    ])
  } catch (err) {
    return { ok: false, result: queryFailed(ctx, 'revenue', err as Error) }
  }

  const out: Collected = { total: 0, memberships: 0, dues: 0, inventory: 0, by_mode: { cash: 0, upi: 0, card: 0 }, transactions: 0 }
  const add = (kind: 'memberships' | 'dues' | 'inventory', amount: number, mode: string) => {
    out[kind] += amount
    out.total += amount
    out.transactions += 1
    if (mode in out.by_mode) out.by_mode[mode as Mode] += amount
  }
  for (const r of ms as Array<{ amount: number; admission_fee: number; due_amount: number; payment_mode: string; created_at: string; start_date: string; member: { is_imported?: boolean } | null }>) {
    if (isImportedMembership(r)) continue
    add('memberships', r.amount + r.admission_fee - r.due_amount, r.payment_mode)
  }
  for (const r of dp) add('dues', Number(r.amount), r.payment_mode)
  for (const r of inv) add('inventory', Number(r.total_price), r.payment_mode)
  return { ok: true, ...out }
}

const PERIODS = ['today', 'this_month', 'last_month', 'last_30_days', 'this_year'] as const

/** Inclusive-start / exclusive-end IST range for a named period. */
export function periodRange(period: (typeof PERIODS)[number], today: string) {
  switch (period) {
    case 'today': return { from: today, toExclusive: addDays(today, 1) }
    case 'this_month': return monthRange(today)
    case 'last_month': {
      const cur = monthRange(today).from
      const prev = new Date(Date.UTC(Number(cur.slice(0, 4)), Number(cur.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10)
      return { from: prev, toExclusive: cur }
    }
    case 'last_30_days': return { from: addDays(today, -29), toExclusive: addDays(today, 1) }
    case 'this_year': return { from: `${today.slice(0, 4)}-01-01`, toExclusive: addDays(today, 1) }
  }
}

const shape = { period: z.enum(PERIODS).describe('Reporting window, in IST calendar days.') }

export const revenueReport: McpToolDef<typeof shape> = {
  name: 'revenue_report',
  title: 'Revenue report',
  description:
    'Money collected in a period (INR): total, split by memberships / dues collected / inventory sales, and by payment mode (cash, UPI, card). Uses the same rule as the Payments page.',
  inputSchema: shape,
  annotations: READ_ANNOTATIONS,
  async handler({ period }, ctx) {
    const today = istToday()
    const range = periodRange(period, today)
    const c = await collectedBetween(ctx, range.from, range.toExclusive)
    if (!c.ok) return c.result
    return {
      ok: true,
      data: {
        period,
        from: range.from,
        to: addDays(range.toExclusive, -1),
        total: money(c.total),
        memberships: money(c.memberships),
        dues_collected: money(c.dues),
        inventory_sales: money(c.inventory),
        by_payment_mode: { cash: money(c.by_mode.cash), upi: money(c.by_mode.upi), card: money(c.by_mode.card) },
        transactions: c.transactions,
      },
    }
  },
}
