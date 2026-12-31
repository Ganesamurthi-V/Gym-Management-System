import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/** A query builder that records its calls and answers like PostgREST: at most 1000 rows. */
const db = vi.hoisted(() => ({ rows: 0, error: null as null | { message: string }, calls: [] as unknown[][] }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const builder = () => {
      let from = 0
      let to = 999
      const q: Record<string, unknown> = {
        then: (resolve: (v: unknown) => void) => {
          const n = Math.max(0, Math.min(to + 1, db.rows) - from)
          const data = Array.from({ length: Math.min(n, 1000) }, (_, i) => ({ id: `m${from + i}` }))
          resolve(db.error ? { data: null, error: db.error, count: null } : { data, error: null, count: db.rows })
        },
      }
      for (const name of ['select', 'eq', 'order', 'limit', 'range']) {
        q[name] = (...args: unknown[]) => {
          db.calls.push([name, ...args])
          if (name === 'limit') to = from + (args[0] as number) - 1
          if (name === 'range') [from, to] = args as [number, number]
          return q
        }
      }
      return q
    }
    return { from: builder, auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }
  },
}))
vi.mock('server-only', () => ({}))
vi.mock('react', async (actual) => ({ ...(await actual<object>()), cache: <T,>(fn: T) => fn }))
vi.mock('@/lib/rateLimit', () => ({ checkRateLimit: async () => ({ allowed: true }), ROUTE_LIMITS: {} }))
vi.mock('@/lib/supabase/queries', () => ({ getGymForUser: async () => ({ id: 'g' }) }))
vi.mock('@/lib/subscriptionGuard', () => ({ assertGymWritable: () => null }))

import { GET } from '@/app/api/members/route'
import { getMemberPortalRows } from '@/features/member-app/services/memberAppService'
import { createClient } from '@/lib/supabase/server'
import * as fetchAll from '@/lib/supabase/fetch-all'
import { loadPage } from '../owner/loadPage'

const EditMembersPage = loadPage<() => Promise<unknown>>('app/owner/members/bulk-edit/page.tsx', {
  '@/lib/supabase/server': { createClient },
  '@/lib/supabase/fetch-all': fetchAll,
  '@/lib/owner/access': { requireOwnerAccess: async () => ({ gym: { id: 'g' } }) },
  './BulkEditClient': { EditMembersClient: 'EditMembersClient' },
})

const orders = () => db.calls.filter(c => c[0] === 'order').map(c => c[1])

beforeEach(() => {
  db.rows = 2500
  db.error = null
  db.calls = []
})

describe('members API', () => {
  it('allows pages of 500 with a stable order', async () => {
    const res = await GET(new NextRequest('http://x/api/members?limit=500&offset=0'))
    expect((await res.json()).data).toHaveLength(500)
    expect(orders()).toEqual(['created_at', 'id'])
  })
})

describe('member app portal rows', () => {
  it('reads every member, newest first', async () => {
    expect(await getMemberPortalRows('g')).toHaveLength(2500)
    expect(orders().slice(0, 2)).toEqual(['created_at', 'id'])
  })
  it('throws instead of showing no members', async () => {
    db.error = { message: 'boom' }
    await expect(getMemberPortalRows('g')).rejects.toThrow('boom')
  })
})

describe('bulk edit page', () => {
  it('loads every member', async () => {
    const element = await EditMembersPage() as unknown as { props: { members: unknown[] } }
    expect(element.props.members).toHaveLength(2500)
    expect(orders().slice(0, 2)).toEqual(['member_number', 'id'])
  })
  it('throws on a failed query', async () => {
    db.error = { message: 'boom' }
    await expect(EditMembersPage()).rejects.toThrow('boom')
  })
})
