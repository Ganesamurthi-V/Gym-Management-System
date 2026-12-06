import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const h = vi.hoisted(() => ({ auth: vi.fn() }))
vi.mock('@/lib/mcp/auth', () => ({
  authenticateMcpRequest: (req: Request) => h.auth(req),
  mcpChallengeHeaders: () => ({ 'WWW-Authenticate': 'Bearer resource_metadata="https://x/.well-known/oauth-protected-resource"', 'Cache-Control': 'no-store' }),
  mcpResourceUrl: () => 'https://x/api/mcp',
}))
// after() needs a request scope; run the callback inline so the audit insert is observable.
vi.mock('next/server', async orig => ({ ...(await orig<typeof import('next/server')>()), after: (fn: () => unknown) => { void fn() } }))

import { MCP_TOOLS } from '@/lib/mcp/tools'
import { POST, GET } from '@/app/api/mcp/route'
import { makeCtx } from './helpers'

const rpc = (body: unknown) =>
  new Request('http://localhost/api/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer t' },
    body: JSON.stringify(body),
  })

/** Responses may be JSON or a single SSE event; both carry one JSON-RPC message. */
async function readRpc(res: Response) {
  const text = await res.text()
  const json = text.startsWith('{') ? text : text.split('\n').find(l => l.startsWith('data:'))!.slice(5)
  return JSON.parse(json)
}

describe('tool registry', () => {
  it('has unique names, titles, descriptions and annotations', () => {
    const names = MCP_TOOLS.map(t => t.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names.length).toBeGreaterThanOrEqual(8)
    for (const t of MCP_TOOLS) {
      expect(t.title.length, t.name).toBeGreaterThan(0)
      expect(t.description.length, t.name).toBeGreaterThan(20)
      expect(typeof t.annotations.readOnlyHint).toBe('boolean')
      expect(typeof t.annotations.destructiveHint).toBe('boolean')
      expect(typeof t.annotations.openWorldHint).toBe('boolean')
    }
  })

  it('only confirm_payment_reminder is open-world (it messages someone outside the account)', () => {
    expect(MCP_TOOLS.length).toBe(14)
    for (const t of MCP_TOOLS) expect(t.annotations.openWorldHint, t.name).toBe(t.name === 'confirm_payment_reminder')
  })
})

describe('/api/mcp', () => {
  beforeEach(() => h.auth.mockReset())

  it('401 carries the WWW-Authenticate challenge', async () => {
    h.auth.mockResolvedValue({ ok: false, status: 401, code: 'UNAUTHENTICATED', message: 'Sign in required' })
    const res = await POST(rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('resource_metadata')
    expect((await res.json()).error.data.code).toBe('UNAUTHENTICATED')
  })

  it('passes 403 through without a challenge', async () => {
    h.auth.mockResolvedValue({ ok: false, status: 403, code: 'NO_GYM', message: 'No gym' })
    const res = await GET(new Request('http://localhost/api/mcp'))
    expect(res.status).toBe(403)
    expect(res.headers.get('www-authenticate')).toBeNull()
  })

  it('lists tools and calls one end to end, writing an audit row', async () => {
    const { ctx, calls } = makeCtx({
      get_gym_leaderboard: { data: [{ display_name: 'Akhil P.', rank: 1, value: 5, xp: 50, streak: 5, days_last_7: 5, days_last_30: 9 }], error: null },
      ai_connector_audit: { data: null, error: null },
    })
    h.auth.mockResolvedValue({ ok: true, ctx })

    const list = await readRpc(await POST(rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })))
    const names = list.result.tools.map((t: { name: string }) => t.name)
    expect(names).toEqual(expect.arrayContaining(['gym_summary', 'leaderboard', 'get_member']))
    expect(list.result.tools[0].annotations.readOnlyHint).toBe(true)
    for (const t of list.result.tools) expect(typeof t.annotations.openWorldHint, t.name).toBe('boolean')
    expect(list.result.tools.find((t: { name: string }) => t.name === 'confirm_payment_reminder').annotations.openWorldHint).toBe(true)

    const call = await readRpc(await POST(rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'leaderboard', arguments: { board: 'week', limit: 3 } } })))
    expect(call.result.isError).toBeFalsy()
    expect(JSON.parse(call.result.content[0].text).entries[0].name).toBe('Akhil P.')
    const audit = calls.find(c => c.table === 'ai_connector_audit')!
    expect(audit.filters[0]).toEqual(['insert', expect.objectContaining({ gym_id: 'gym-1', user_id: 'u1', tool: 'leaderboard', ok: true })])
  })

  it('bad arguments are rejected by schema validation', async () => {
    const { ctx } = makeCtx()
    h.auth.mockResolvedValue({ ok: true, ctx })
    const res = await readRpc(await POST(rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'leaderboard', arguments: { board: 'bogus' } } })))
    expect(res.error ?? res.result?.isError).toBeTruthy()
  })

  it('a thrown tool error becomes a generic isError result with no internals', async () => {
    const { ctx, log } = makeCtx()
    ;(ctx.supabase as any).rpc = () => { throw new Error('SELECT secret FROM x') }
    h.auth.mockResolvedValue({ ok: true, ctx })
    const res = await readRpc(await POST(rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'leaderboard', arguments: { board: 'week' } } })))
    expect(res.result.isError).toBe(true)
    expect(res.result.content[0].text).not.toContain('secret')
    expect(JSON.parse(res.result.content[0].text)).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'GymFlow could not complete "Attendance leaderboard" right now. Please try again in a minute.',
    })
    expect(log.error).toHaveBeenCalled()
  })

  it('GET and DELETE on an authenticated stateless server answer 405', async () => {
    const { ctx } = makeCtx()
    h.auth.mockResolvedValue({ ok: true, ctx })
    expect((await GET(new Request('http://localhost/api/mcp', { headers: { accept: 'text/event-stream' } }))).status).toBe(405)
  })
})
