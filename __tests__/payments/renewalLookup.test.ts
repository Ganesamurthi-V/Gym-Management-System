import { describe, expect, it, vi } from 'vitest'
import * as utils from '@/lib/utils'
import * as importMembership from '@/lib/payments/import-membership'
import * as paymentsRows from '@/lib/payments/rows'
import * as fetchAll from '@/lib/supabase/fetch-all'
import { loadPage } from '../owner/loadPage'

const state = vi.hoisted(() => ({ groups: [] as number[], fail: false }))

// 1000 memberships, one per member; members m0-m9 have 150 older ones each, m999 has one.
const rows = Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, member_id: `m${i}`, created_at: '2026-06-01' }))
const older = [...Array.from({ length: 1500 }, (_, i) => ({ member_id: `m${Math.floor(i / 150)}` })), { member_id: 'm999' }]

const createClient = async () => ({
  from: (table: string) => {
    let ids: string[] | null = null
    let columns = ''
    let window: [number, number] = [0, 999]
    const q: Record<string, unknown> = {
      then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => {
        if (table === 'memberships' && columns === 'member_id') {
          state.groups.push(ids!.length)
          if (state.fail) return resolve({ data: null, error: { message: 'boom' } })
          return Promise.resolve({ data: older.filter(r => ids!.includes(r.member_id)).slice(window[0], Math.min(window[1], window[0] + 999) + 1), error: null }).then(resolve, reject)
        }
        resolve({ data: table === 'memberships' ? rows.slice(window[0], window[1] + 1) : [], error: null })
      },
    }
    for (const name of ['eq', 'gt', 'gte', 'lt', 'order', 'limit']) q[name] = () => q
    q.select = (c: string) => { columns = c; return q }
    q.in = (_c: string, v: string[]) => { ids = v; return q }
    q.range = (from: number, to: number) => { window = [from, to]; return q }
    return q
  },
})

const PaymentsPage = loadPage<() => Promise<{ props: { payments: { member_id: string; is_renewal: boolean }[] } }>>('app/owner/payments/page.tsx', {
  '@/lib/supabase/server': { createClient },
  '@/lib/supabase/fetch-all': fetchAll,
  '@/lib/owner/access': { requireOwnerAccess: async () => ({ gym: { id: 'g' } }) },
  '@/lib/utils': utils,
  '@/lib/payments/rows': paymentsRows,
  '@/lib/payments/import-membership': importMembership,
  './PaymentsClient': { PaymentsClient: 'PaymentsClient' },
  '@/lib/perf': { startPageTimer: () => () => {}, timed: (_n: string, fn: () => unknown) => fn() },
})

describe('payments page: earlier memberships', () => {
  it('asks in groups of 100 ids and misses no member past 1000 rows', async () => {
    const { props } = await PaymentsPage()
    expect(Math.max(...state.groups)).toBe(100)
    expect(props.payments.filter(p => p.is_renewal).map(p => p.member_id))
      .toEqual([...Array.from({ length: 10 }, (_, i) => `m${i}`), 'm999'])
  })

  it('keeps the error text', async () => {
    state.fail = true
    await expect(PaymentsPage()).rejects.toThrow('Could not load earlier memberships: boom')
  })
})
