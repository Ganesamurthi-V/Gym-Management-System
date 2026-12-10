import { describe, it, expect, vi, beforeEach } from 'vitest'

// Server actions are public POST endpoints: a lapsed or banned gym must be refused by them just as
// withAuth refuses it on the API routes, and the member-app bulk/row actions are bounded and rate limited.

const state = vi.hoisted(() => ({
  gym: null as Record<string, unknown> | null,
  allowed: true,
  member: null as Record<string, unknown> | null,
}))

const LAPSED = { id: 'g1', is_active: true, subscription_status: 'active', plan_type: 'monthly', trial_ends_at: null, subscription_ends_at: '2020-01-01T00:00:00Z' }
const BANNED = { ...LAPSED, is_active: false, subscription_ends_at: '2099-01-01T00:00:00Z' }
const ACTIVE = { ...LAPSED, subscription_ends_at: '2099-01-01T00:00:00Z' }

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => {
  // Every chain ends in the gym row; the gates run before any other query in these tests.
  const chain: Record<string, unknown> = {}
  for (const k of ['select', 'eq', 'in', 'order', 'limit', 'range']) chain[k] = () => chain
  chain.single = async () => ({ data: state.gym, error: null })
  chain.maybeSingle = async () => ({ data: state.gym, error: null })
  return {
    createClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
      from: () => chain,
    }),
  }
})
vi.mock('@/lib/dal', () => ({
  getAuthUser: async () => ({ user: { id: 'u1' } }),
  getGymCore: async () => ({ gym: state.gym }),
}))
vi.mock('@/lib/rateLimit', () => ({ checkRateLimit: async () => ({ allowed: state.allowed }) }))
vi.mock('@/lib/cache', () => ({ cacheWrapper: async (_k: string, _t: number, fn: () => unknown) => fn() }))
vi.mock('@/lib/logger', () => {
  const l = { info: () => {}, error: () => {}, start: () => {}, end: () => {}, summary: () => {}, child: () => l }
  return { apiLogger: () => l, logger: l }
})

// The first dynamic import of each action module transforms a large graph; the default 5s is too tight.
vi.setConfig({ testTimeout: 30000 })

const ENDED ='Your subscription has ended. Renew to make changes.'

beforeEach(() => { state.gym = ACTIVE; state.allowed = true })

describe('members actions refuse a lapsed or banned gym', () => {
  it.each([['lapsed', LAPSED], ['banned', BANNED]])('export is refused for a %s gym', async (_n, gym) => {
    state.gym = gym
    const { exportMembersToExcelAction } = await import('@/app/owner/members/actions')
    expect(await exportMembersToExcelAction('g1', 'all', '', '')).toEqual({ success: false, error: ENDED })
  })

  it('load more is refused for a lapsed gym', async () => {
    state.gym = LAPSED
    const { loadMoreMembersAction } = await import('@/app/owner/members/actions')
    expect(await loadMoreMembersAction('g1', 0, 50)).toEqual({ success: false, error: ENDED })
  })
})

describe('payments and attendance actions', () => {
  it('getAllTimePayments throws for a lapsed gym', async () => {
    state.gym = LAPSED
    const { getAllTimePayments } = await import('@/app/owner/payments/actions')
    await expect(getAllTimePayments('g1')).rejects.toThrow(ENDED)
  })

  it('fetchAttendanceLogsAction refuses a lapsed gym', async () => {
    state.gym = LAPSED
    const { fetchAttendanceLogsAction } = await import('@/app/owner/members/attendance/actions')
    expect(await fetchAttendanceLogsAction('g1', null, null, 'all')).toEqual({ success: false, error: ENDED })
  })

  it.each(['2026-99-99', '2026-02-30', "x' or 1=1", '2026-1-1'])('fetchAttendanceLogsAction rejects date %s', async (bad) => {
    const { fetchAttendanceLogsAction } = await import('@/app/owner/members/attendance/actions')
    expect(await fetchAttendanceLogsAction('g1', bad, null, 'all')).toEqual({ success: false, error: 'Invalid date or session filter' })
  })
})

describe('member-app bulk and row actions', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)

  it('rejects more than 200 members and non-UUID ids', async () => {
    const { memberBulkAction } = await import('@/app/owner/member-app/actions')
    expect((await memberBulkAction('bulk_suspend', ids(201))).success).toBe(false)
    expect((await memberBulkAction('bulk_suspend', ['not-a-uuid'])).message).toMatch(/between 1 and 200/)
  })

  it('is rate limited', async () => {
    state.allowed = false
    const { memberBulkAction, memberRowAction } = await import('@/app/owner/member-app/actions')
    expect((await memberBulkAction('bulk_suspend', ids(1))).message).toMatch(/Too many requests/)
    expect((await memberRowAction('suspend_access', ids(1)[0])).message).toMatch(/Too many requests/)
  })

  it('reset_password and force_logout no longer fake success', async () => {
    const { memberRowAction } = await import('@/app/owner/member-app/actions')
    expect(await memberRowAction('reset_password', ids(1)[0])).toEqual({ success: false, message: 'Not available' })
    expect(await memberRowAction('force_logout', ids(1)[0])).toEqual({ success: false, message: 'Not available' })
  })
})

describe('prepareMemberInvitation (MEM-6)', () => {
  it('refuses a suspended member with a permanent failure', async () => {
    const row = { id: 'm1', name: 'A', phone: '9999999999', email: null, auth_user_id: null, portal_enabled: true, portal_suspended: true, invitation_status: 'not_sent' }
    const chain: Record<string, unknown> = {}
    for (const k of ['select', 'eq']) chain[k] = () => chain
    chain.single = async () => ({ data: row, error: null })
    const svc = { from: () => chain } as never
    const { prepareMemberInvitation } = await import('@/lib/member-invitation-server')
    const res = await prepareMemberInvitation(svc, { gymId: 'g1', memberId: 'm1' })
    expect(res).toMatchObject({ ok: false, code: 'SUSPENDED', permanent: true })
  })
})
