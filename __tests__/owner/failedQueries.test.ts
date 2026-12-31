import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Every query succeeds and is empty, except the one `db.failing` picks out. */
const db = vi.hoisted(() => ({ failing: ((_table: string, _columns: string) => false) as (table: string, columns: string) => boolean }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async () => ({ data: null, error: { message: 'no rpc' } }),
    from: (table: string) => {
      let columns = ''
      const q: Record<string, unknown> = {
        then: (resolve: (v: unknown) => void) => resolve(
          db.failing(table, columns)
            ? { data: null, count: null, error: { message: `boom ${table}` } }
            : { data: [], count: 0, error: null },
        ),
      }
      for (const name of ['select', 'eq', 'gt', 'gte', 'lt', 'in', 'order', 'limit', 'range']) {
        q[name] = (...args: unknown[]) => {
          if (name === 'select') columns = String(args[0])
          return q
        }
      }
      return q
    },
  }),
}))
import { createClient } from '@/lib/supabase/server'
import * as utils from '@/lib/utils'
import * as dateFns from 'date-fns'
import * as periods from '@/lib/gamification/periods'
import * as importMembership from '@/lib/payments/import-membership'
import * as fetchAll from '@/lib/supabase/fetch-all'
import * as paymentsRows from '@/lib/payments/rows'
import { loadPage } from './loadPage'

const modules = {
  '@/lib/supabase/server': { createClient },
  '@/lib/supabase/fetch-all': fetchAll,
  '@/lib/owner/access': { requireOwnerAccess: async () => ({ gym: { id: 'g', name: 'G' } }) },
  '@/lib/utils': utils,
  'date-fns': dateFns,
  '@/lib/gamification/periods': periods,
  '@/lib/payments/import-membership': importMembership,
  '@/lib/payments/rows': paymentsRows,
  './DuesClient': { DuesClient: 'DuesClient' },
  './PaymentsClient': { PaymentsClient: 'PaymentsClient' },
  './DashboardClient': { DashboardClient: 'DashboardClient' },
  './DashboardSkeleton': { DashboardSkeleton: 'DashboardSkeleton' },
  '@/lib/owner/renewal-data': { countPendingRenewals: async () => 0 },
  '@/lib/cache': { cacheWrapper: (_k: string, _t: number, fn: () => unknown) => fn() },
  '@/lib/perf': { startPageTimer: () => () => {}, timed: (_n: string, fn: () => unknown) => fn() },
  '@/lib/logger': { apiLogger: () => ({ start() {}, end() {}, info() {}, error() {}, summary() {} }) },
}
const DuesPage = loadPage<() => Promise<unknown>>('app/owner/dues/page.tsx', modules)
const PaymentsPage = loadPage<() => Promise<unknown>>('app/owner/payments/page.tsx', modules)
const DashboardPage = loadPage<() => Promise<unknown>>('app/owner/dashboard/page.tsx', modules)

type Element = { type: (props: unknown) => Promise<unknown>; props: { children: Element } & Record<string, unknown> }

/** The dashboard's data sits inside Suspense, so render that child. */
async function renderDashboard() {
  const page = await DashboardPage() as unknown as Element
  const data = page.props.children
  return data.type(data.props)
}

beforeEach(() => {
  db.failing = () => false
})

describe('a failed query is an error, not a zero', () => {
  it('pages render when every query succeeds', async () => {
    await expect(DuesPage()).resolves.toBeTruthy()
    await expect(PaymentsPage()).resolves.toBeTruthy()
    await expect(renderDashboard()).resolves.toBeTruthy()
  })

  it('dues', async () => {
    db.failing = t => t === 'members'
    await expect(DuesPage()).rejects.toThrow('boom members')
  })

  for (const table of ['memberships', 'inventory_sales', 'members', 'due_payments']) {
    it(`payments: ${table}`, async () => {
      db.failing = t => t === table
      await expect(PaymentsPage()).rejects.toThrow(`boom ${table}`)
    })
  }

  const fallback: Array<[string, string]> = [
    ['memberships', 'member_id, end_date'],
    ['attendance', '*'],
    ['memberships', 'amount, admission_fee'],
    ['members', 'pending_amount'],
    ['due_payments', 'amount'],
    ['members', 'id'],
  ]
  for (const [table, columns] of fallback) {
    it(`dashboard: ${table} (${columns})`, async () => {
      db.failing = (t, c) => t === table && (columns === 'id' ? c === 'id' : c.startsWith(columns))
      await expect(renderDashboard()).rejects.toThrow(`boom ${table}`)
    })
  }
})
