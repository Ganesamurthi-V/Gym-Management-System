import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { createPreview, consumePreview, PREVIEW_INVALID_MESSAGE } from '@/lib/mcp/previews'

/** In-memory ai_action_previews that applies the same filters the real UPDATE would. */
function fakeStore() {
  const rows: Record<string, any>[] = []
  let n = 0
  const supabase = {
    from: (t: string) => {
      expect(t).toBe('ai_action_previews')
      return {
        insert: (row: any) => ({
          select: () => ({
            single: async () => {
              const r = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, used_at: null, ...row }
              rows.push(r)
              return { data: { id: r.id }, error: null }
            },
          }),
        }),
        update: (patch: any) => {
          const f: [string, any][] = []
          const nulls: string[] = []
          let gt: [string, string] | null = null
          const q: any = {
            eq: (c: string, v: any) => (f.push([c, v]), q),
            is: (c: string) => (nulls.push(c), q),
            gt: (c: string, v: string) => ((gt = [c, v]), q),
            select: () => ({
              maybeSingle: async () => {
                const hit = rows.find(r =>
                  f.every(([c, v]) => r[c] === v) && nulls.every(c => r[c] === null) && (!gt || r[gt[0]] > gt[1]))
                if (!hit) return { data: null, error: null }
                Object.assign(hit, patch)
                return { data: { args: hit.args }, error: null }
              },
            }),
          }
          return q
        },
      }
    },
  }
  return { rows, supabase }
}

const mkCtx = (supabase: unknown, over: Record<string, unknown> = {}) =>
  ({ userId: 'u1', clientId: 'c', gym: { id: 'g1', name: 'Gym' }, supabase, log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() }, ...over }) as any

describe('previews', () => {
  it('create sets a 10 minute expiry and stores gym and user from ctx', async () => {
    const { rows, supabase } = fakeStore()
    const before = Date.now()
    const r = await createPreview(mkCtx(supabase), 'a', { x: 1 }, { s: 1 })
    expect(r.ok).toBe(true)
    const ms = Date.parse(rows[0].expires_at) - before
    expect(ms).toBeGreaterThan(9.9 * 60_000)
    expect(ms).toBeLessThanOrEqual(10 * 60_000 + 1000)
    expect(rows[0]).toMatchObject({ gym_id: 'g1', user_id: 'u1', action: 'a' })
  })

  it('consume is single-use', async () => {
    const { supabase } = fakeStore()
    const ctx = mkCtx(supabase)
    const c = await createPreview(ctx, 'a', { x: 1 }, {})
    if (!c.ok) throw new Error('create failed')
    expect(await consumePreview(ctx, c.preview_id, 'a')).toEqual({ ok: true, args: { x: 1 } })
    expect(await consumePreview(ctx, c.preview_id, 'a')).toMatchObject({ ok: false, code: 'PREVIEW_INVALID', message: PREVIEW_INVALID_MESSAGE })
  })

  it('expired, wrong action, other gym and other user all fail', async () => {
    const { rows, supabase } = fakeStore()
    const ctx = mkCtx(supabase)
    const c = await createPreview(ctx, 'a', {}, {})
    if (!c.ok) throw new Error('create failed')
    expect(await consumePreview(ctx, c.preview_id, 'b')).toMatchObject({ code: 'PREVIEW_INVALID' })
    expect(await consumePreview(mkCtx(supabase, { gym: { id: 'g2', name: 'x' } }), c.preview_id, 'a')).toMatchObject({ code: 'PREVIEW_INVALID' })
    expect(await consumePreview(mkCtx(supabase, { userId: 'u2' }), c.preview_id, 'a')).toMatchObject({ code: 'PREVIEW_INVALID' })
    rows[0].expires_at = new Date(Date.now() - 1000).toISOString()
    expect(await consumePreview(ctx, c.preview_id, 'a')).toMatchObject({ code: 'PREVIEW_INVALID' })
  })

  it('a database error is not reported as an expired preview', async () => {
    const supabase = { from: () => ({ update: () => { const q: any = { eq: () => q, is: () => q, gt: () => q, select: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'boom' } }) }) }; return q } }) }
    expect(await consumePreview(mkCtx(supabase), 'id', 'a')).toMatchObject({ ok: false, code: 'PREVIEW_FAILED' })
  })
})
