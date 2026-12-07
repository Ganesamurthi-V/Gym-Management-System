import { vi } from 'vitest'
import type { McpContext } from '@/lib/mcp/types'

export type Call = { table?: string; rpc?: string; args?: unknown; filters: Array<[string, ...unknown[]]> }

/**
 * Chainable PostgREST stand-in. Every builder method records itself; awaiting (or maybeSingle) resolves
 * to the next canned response for that table/rpc. `calls` lets tests assert which filters were applied.
 */
export function fakeSupabase(responses: Record<string, unknown | unknown[]>) {
  const calls: Call[] = []
  const queues = new Map<string, unknown[]>(
    Object.entries(responses).map(([k, v]) => [k, Array.isArray(v) && (v as unknown[]).every(x => x && typeof x === 'object' && ('data' in (x as object) || 'error' in (x as object))) ? [...(v as unknown[])] : [v]]),
  )
  const next = (key: string) => {
    const q = queues.get(key)
    const r = q && q.length > 1 ? q.shift() : q?.[0]
    return r ?? { data: [], error: null }
  }
  const builder = (call: Call, key: string) => {
    const b: any = new Proxy(function () {}, {
      get(_t, prop: string) {
        if (prop === 'then') return (res: (v: unknown) => void) => res(next(key))
        if (prop === 'maybeSingle' || prop === 'single') {
          return () => { call.filters.push([prop]); const r = next(key) as any; return Promise.resolve(Array.isArray(r.data) ? { ...r, data: r.data[0] ?? null } : r) }
        }
        return (...a: unknown[]) => { call.filters.push([prop, ...a]); return b }
      },
    })
    return b
  }
  const client = {
    from: (table: string) => { const call: Call = { table, filters: [] }; calls.push(call); return builder(call, table) },
    rpc: (rpc: string, args: unknown) => { const call: Call = { rpc, args, filters: [] }; calls.push(call); return builder(call, rpc) },
  }
  return { client, calls }
}

export function makeCtx(responses: Record<string, unknown | unknown[]> = {}) {
  const { client, calls } = fakeSupabase(responses)
  const log = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn(), start: vi.fn(), end: vi.fn(), summary: vi.fn() }
  const ctx = { userId: 'u1', clientId: 'claude', gym: { id: 'gym-1', name: 'Iron Gym' }, supabase: client, log } as unknown as McpContext
  return { ctx, calls, log }
}
