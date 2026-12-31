/** A stand-in for PostgREST that, like it, never returns more than 1,000 rows per request. */

export type Row = Record<string, unknown>

export interface Call {
  table: string
  verb: 'select' | 'delete' | 'upsert'
  /** Number of ids sent in `.in(...)`, which travel in the URL. */
  inSize?: number
  from?: number
  rows?: Row[]
}

export function fakeRest(tables: Record<string, Row[]>) {
  const calls: Call[] = []
  let running = 0
  const state = {
    tables,
    calls,
    peak: 0,
    fail: (() => false) as (call: Call) => boolean,
    client: {
      from(table: string) {
        const filters: Array<(r: Row) => boolean> = []
        const orders: Array<[string, boolean]> = []
        const call: Call = { table, verb: 'select' }
        let range: [number, number] = [0, Infinity]
        let limit = Infinity
        let single = false
        const run = () => {
          calls.push(call)
          if (state.fail(call)) return { data: null, error: { code: 'XX000', message: `boom ${table}` } }
          const all = tables[table] ?? []
          const match = (r: Row) => filters.every(f => f(r))
          if (call.verb === 'upsert') return { data: null, error: null }
          if (call.verb === 'delete') {
            tables[table] = all.filter(r => !match(r))
            return { data: null, error: null }
          }
          const found = all.filter(match).sort((a, b) => {
            for (const [column, ascending] of orders) {
              const x = String(a[column]), y = String(b[column])
              if (x !== y) return (x < y ? -1 : 1) * (ascending ? 1 : -1)
            }
            return 0
          })
          const data = found.slice(range[0], Math.min(range[1] + 1, range[0] + Math.min(limit, 1000)))
          return { data: single ? data[0] ?? null : data, error: null }
        }
        const q = {
          select: () => q,
          delete: () => { call.verb = 'delete'; return q },
          upsert: (rows: Row[]) => { call.verb = 'upsert'; call.rows = rows; return q },
          eq: (column: string, value: unknown) => { filters.push(r => r[column] === value); return q },
          in: (column: string, values: unknown[]) => {
            const set = new Set(values)
            call.inSize = values.length
            filters.push(r => set.has(r[column]))
            return q
          },
          order: (column: string, o?: { ascending?: boolean }) => { orders.push([column, o?.ascending !== false]); return q },
          range: (from: number, to: number) => { range = [from, to]; call.from = from; return q },
          limit: (n: number) => { limit = n; return q },
          maybeSingle: () => { single = true; return q },
          then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
            state.peak = Math.max(state.peak, ++running)
            return new Promise(done => setTimeout(done, 0))
              .then(() => { running--; return run() })
              .then(resolve, reject)
          },
        }
        return q
      },
    },
  }
  return state
}

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
