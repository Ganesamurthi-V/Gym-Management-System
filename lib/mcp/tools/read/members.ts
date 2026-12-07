import { z } from 'zod'
import type { McpToolDef, McpToolResult } from '@/lib/mcp/types'
import { formatMemberId } from '@/types'
import { daysBetween, latestMembership, money, redactMember, statusFor, type RawMemberRow } from '@/lib/mcp/redact'
import { READ_ANNOTATIONS, MEMBER_SELECT, addDays, escapeLike, istToday, parseMemberRef, queryFailed } from './shared'

/** Newest plan first, one row, so `memberships[0]` is the plan that decides status. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- postgrest-js builder generics do not compose here
function withLatestPlan<T extends { order: any; limit: any }>(q: T): T {
  return (q as any)
    .order('end_date', { referencedTable: 'memberships', ascending: false })
    .limit(1, { referencedTable: 'memberships' })
}

// ── list_expiring_memberships ───────────────────────────────

const expiringShape = {
  within_days: z.number().int().min(1).max(60).default(7).describe('Plans ending from today up to this many days ahead.'),
  include_expired_last_days: z.number().int().min(0).max(30).default(0).describe('Also include plans that ended in the last N days and were not renewed.'),
  limit: z.number().int().min(1).max(50).default(25),
}

export const listExpiringMemberships: McpToolDef<typeof expiringShape> = {
  name: 'list_expiring_memberships',
  title: 'Expiring memberships',
  description:
    "Members whose current plan ends soon (and optionally ones that just lapsed), soonest first, with plan, end date and pending dues. Only each member's latest plan counts, so members who already renewed are not listed.",
  inputSchema: expiringShape,
  annotations: READ_ANNOTATIONS,
  async handler({ within_days, include_expired_last_days, limit }, ctx) {
    const today = istToday()
    const from = addDays(today, -include_expired_last_days)
    const to = addDays(today, within_days)
    // Candidate members have a plan ending in the window; the latest-plan check below drops the renewed ones.
    const { data, error } = await withLatestPlan(
      ctx.supabase
        .from('members')
        .select(`${MEMBER_SELECT}, window:memberships!fk_memberships_member_same_gym!inner(end_date)`)
        .eq('gym_id', ctx.gym.id)
        .gte('window.end_date', from)
        .lte('window.end_date', to),
    ).limit(500)
    if (error) return queryFailed(ctx, 'expiring memberships', error)

    const rows = ((data ?? []) as unknown as RawMemberRow[])
      .map(r => redactMember(r, today))
      .filter(m => m.end_date !== null && m.end_date >= from && m.end_date <= to)
      .sort((a, b) => (a.end_date! < b.end_date! ? -1 : a.end_date! > b.end_date! ? 1 : 0))
    return { ok: true, data: { as_of_ist: today, total: rows.length, members: rows.slice(0, limit) } }
  },
}

// ── list_pending_dues ───────────────────────────────────────

const duesShape = {
  limit: z.number().int().min(1).max(50).default(25),
  min_amount: z.number().min(0).optional().describe('Only members owing at least this many rupees.'),
}

const TOTAL_PAGE_SIZE = 1000
const MAX_TOTAL_PAGES = 20

export const listPendingDues: McpToolDef<typeof duesShape> = {
  name: 'list_pending_dues',
  title: 'Pending dues',
  description: 'Members who owe money, largest amount first, plus the total owed across the whole gym (INR).',
  inputSchema: duesShape,
  annotations: READ_ANNOTATIONS,
  async handler({ limit, min_amount }, ctx) {
    // Totals come from every owing member, not just the page shown. PostgREST caps one response at
    // 1000 rows, so page until a short page (bounded, and flagged as partial if the bound is hit).
    let total = 0
    let owing = 0
    let partial = false
    for (let page = 0; ; page++) {
      if (page === MAX_TOTAL_PAGES) { partial = true; break }
      const { data: rows, error: pageError } = await ctx.supabase
        .from('members')
        .select('pending_amount')
        .eq('gym_id', ctx.gym.id)
        .gt('pending_amount', 0)
        .order('id')
        .range(page * TOTAL_PAGE_SIZE, (page + 1) * TOTAL_PAGE_SIZE - 1)
      if (pageError) return queryFailed(ctx, 'pending dues', pageError)
      for (const r of rows ?? []) { total += Number(r.pending_amount); owing++ }
      if ((rows ?? []).length < TOTAL_PAGE_SIZE) break
    }

    const { data, error } = await ctx.supabase
      .from('members')
      .select('member_number, name, pending_amount')
      .eq('gym_id', ctx.gym.id)
      .gte('pending_amount', Math.max(1, min_amount ?? 1))
      .order('pending_amount', { ascending: false })
      .limit(limit)
    if (error) return queryFailed(ctx, 'pending dues', error)
    return {
      ok: true,
      data: {
        total_owed: money(total),
        members_owing: owing,
        ...(partial ? { partial: true, note: `Totals cover only the first ${MAX_TOTAL_PAGES * TOTAL_PAGE_SIZE} owing members (partial).` } : {}),
        members: (data ?? []).map(r => ({ member_id: formatMemberId(r.member_number), name: r.name, pending: money(r.pending_amount) })),
      },
    }
  },
}

// ── search_members ──────────────────────────────────────────

const searchShape = {
  query: z.string().trim().min(1).max(60).describe('Part of a name, or a member id such as GF0012.'),
  status: z.enum(['active', 'expiring', 'expired']).optional(),
  limit: z.number().int().min(1).max(25).default(10),
}

export const searchMembers: McpToolDef<typeof searchShape> = {
  name: 'search_members',
  title: 'Search members',
  description: 'Find members by name or GF member id. Returns plan, end date, status and pending dues; never contact details.',
  inputSchema: searchShape,
  annotations: READ_ANNOTATIONS,
  async handler({ query, status, limit }, ctx) {
    const today = istToday()
    const ref = parseMemberRef(query)
    let q = ctx.supabase.from('members').select(MEMBER_SELECT).eq('gym_id', ctx.gym.id)
    if (ref?.kind === 'number') q = q.eq('member_number', ref.n)
    else if (ref?.kind === 'uuid') q = q.eq('id', ref.id)
    // One filter, not .or(): the term can never add filter clauses of its own.
    else q = q.ilike('name', `%${escapeLike(query)}%`)
    // Status is derived from the latest plan, so it is filtered after the fetch.
    const { data, error } = await withLatestPlan(q.order('name').limit(status ? 200 : limit))
    if (error) return queryFailed(ctx, 'members', error)
    const members = ((data ?? []) as unknown as RawMemberRow[])
      .map(r => redactMember(r, today))
      .filter(m => !status || m.status === status)
      .slice(0, limit)
    return { ok: true, data: { count: members.length, members } }
  },
}

// ── get_member ──────────────────────────────────────────────

const getShape = { member: z.string().trim().min(1).max(40).describe('GF member id such as "GF0012", or a member uuid from search_members.') }

export const getMember: McpToolDef<typeof getShape> = {
  name: 'get_member',
  title: 'Member details',
  description: "One member's plan, dates, status, pending dues, plan history and recent visits. No contact details are returned.",
  inputSchema: getShape,
  annotations: READ_ANNOTATIONS,
  async handler({ member }, ctx): Promise<McpToolResult> {
    const ref = parseMemberRef(member)
    if (!ref) return { ok: false, code: 'INVALID_MEMBER', message: 'Use a member id like GF0012.' }
    const today = istToday()
    let q = ctx.supabase.from('members').select(MEMBER_SELECT).eq('gym_id', ctx.gym.id)
    q = ref.kind === 'number' ? q.eq('member_number', ref.n) : q.eq('id', ref.id)
    const found = await withLatestPlan(q).maybeSingle()
    if (found.error) return queryFailed(ctx, 'the member', found.error)
    if (!found.data) return { ok: false, code: 'NOT_FOUND', message: 'No member with that id in this gym.' }
    const row = found.data as unknown as RawMemberRow & { id: string; created_at: string | null }

    const [visits, plans] = await Promise.all([
      ctx.supabase.from('attendance').select('date, session').eq('gym_id', ctx.gym.id).eq('member_id', row.id).order('date', { ascending: false }).limit(10),
      ctx.supabase.from('memberships').select('plan, start_date, end_date, amount').eq('gym_id', ctx.gym.id).eq('member_id', row.id).order('end_date', { ascending: false }).limit(5),
    ])
    if (visits.error) return queryFailed(ctx, 'member visits', visits.error)
    if (plans.error) return queryFailed(ctx, 'member plans', plans.error)

    const base = redactMember(row, today)
    const last = visits.data?.[0]?.date ?? null
    return {
      ok: true,
      data: {
        ...base,
        member_since: row.created_at ? row.created_at.slice(0, 10) : null,
        current_plan_amount: money(latestMembership(row)?.amount),
        last_visit: last,
        days_since_last_visit: last ? daysBetween(last, today) : null,
        recent_visits: (visits.data ?? []).map(v => ({ date: v.date, session: v.session })),
        plan_history: (plans.data ?? []).map(p => ({
          plan: p.plan, start_date: p.start_date, end_date: p.end_date,
          amount: money(p.amount), status: statusFor(p.end_date, today),
        })),
      },
    }
  },
}
