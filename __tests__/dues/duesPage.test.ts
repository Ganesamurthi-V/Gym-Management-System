import { describe, expect, it } from 'vitest'
import * as fetchAll from '@/lib/supabase/fetch-all'
import { sumPending } from '@/lib/optimistic/money'
import { loadPage } from '../owner/loadPage'

// The page read 500 members, so "Total Pending" was too low and the rest could not be searched.

type Due = { id: string; pending_amount: number }

const rows: Due[] = Array.from({ length: 2500 }, (_, i) => ({ id: `m${i}`, pending_amount: (i % 7) + 1 }))

function duesPage(table: Due[]) {
  const createClient = async () => ({
    from: () => {
      let from = 0
      let to = Infinity
      const q: Record<string, unknown> = {
        // Like PostgREST: never more than 1,000 rows per request.
        then: (resolve: (v: unknown) => void) => resolve({ data: table.slice(from, Math.min(to + 1, from + 1000)), error: null }),
      }
      for (const k of ['select', 'eq', 'gt', 'order']) q[k] = () => q
      q.limit = (n: number) => { to = n - 1; return q }
      q.range = (a: number, b: number) => { from = a; to = b; return q }
      return q
    },
  })
  return loadPage<() => Promise<{ props: { members: Due[] } }>>('app/owner/dues/page.tsx', {
    '@/lib/supabase/server': { createClient },
    '@/lib/supabase/fetch-all': fetchAll,
    '@/lib/owner/access': { requireOwnerAccess: async () => ({ gym: { id: 'g' } }) },
    './DuesClient': { DuesClient: 'DuesClient' },
  })
}

describe('dues of a big gym', () => {
  it.each([1500, 2500])('totals all %i members, highest balance first', async (n) => {
    const table = rows.slice(0, n)
    const { props } = await duesPage(table)()
    expect(props.members).toHaveLength(n)
    expect(sumPending(props.members)).toBe(sumPending(table))
    const amounts = props.members.map(m => m.pending_amount)
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a))
  })

  it('counts a member once when rows shift between pages', async () => {
    const table = rows.slice(0, 1500)
    table.splice(1000, 0, table[999])
    const { props } = await duesPage(table)()
    expect(sumPending(props.members)).toBe(sumPending(rows.slice(0, 1500)))
  })
})
