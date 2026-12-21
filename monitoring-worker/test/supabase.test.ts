import { describe, it, expect, vi } from 'vitest'
import { PROBES } from '../src/config'
import { applySupabase, deepSupabaseFailures, watchdogSupabaseFailure } from '../src/supabase'
import type { ProbeResult } from '../src/probe'
import { runOnce, type Env } from '../src/run'
import { formatMessage } from '../src/telegram'
import { hasGuide } from '../src/guides'

const MIN = 60_000
const noSleep = async () => {}
const URL_OF = (n: string) => PROBES.find((p) => p.name === n)!.url
const DEEP = URL_OF('api-health-deep')
const DOG = URL_OF('api-watchdog')

const deepBody = (db: object, auth: object = db) =>
  JSON.stringify({ status: 'unhealthy', checks: { supabase_db: db, supabase_auth: auth, runtime: { ok: true, latencyMs: 0 } } })
const down = { ok: false, latencyMs: 3000, detail: 'timeout' }
const up = { ok: true, latencyMs: 20 }
const dogDown = JSON.stringify({
  status: 'ok',
  checks: {},
  database: { unresponsive: true, blind: ['db_slow', 'queue_backlog', 'a', 'b', 'c', 'd'], error: 'timeout' },
})
const dogOk = JSON.stringify({ status: 'ok', checks: {} })

function makeKv() {
  let value: string | null = null
  return {
    get: async () => (value === null ? null : JSON.parse(value)),
    put: async (_k: string, v: string) => { value = v },
  } as unknown as KVNamespace
}

/** Fetch fake: everything healthy except the overrides; counts Telegram messages by text. */
function harness(deep: () => Response, dog: () => Response) {
  const sent: string[] = []
  let deepH = deep
  let dogH = dog
  const fn = async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://api.telegram.org/')) {
      sent.push(JSON.parse(String(init?.body)).text)
      return new Response('{}')
    }
    if (url === DEEP) return deepH()
    if (url === DOG) return dogH()
    const p = PROBES.find((x) => x.url === url)!
    if (p.expect.status === 401) return new Response('{}', { status: 401 })
    if (p.name === 'www-site') return new Response('GymFlow')
    if (p.name === 'api-health') return new Response('{"status":"healthy"}')
    return new Response('ok')
  }
  return { fn, sent, set: (d: () => Response, w: () => Response) => { deepH = d; dogH = w } }
}
const env = (kv: KVNamespace): Env => ({ STATE: kv, TELEGRAM_BOT_TOKEN: 'T', TELEGRAM_CHAT_ID: '1', HEALTH_CHECK_SECRET: 'hs' })
const stalled = () => new Response(deepBody(down), { status: 503 })

describe('supabase alert through runOnce', () => {
  it('one CRITICAL for a stall, then one RECOVERED', async () => {
    const kv = makeKv()
    const h = harness(stalled, () => new Response(dogDown))
    await runOnce(env(kv), h.fn as never, 1000 * MIN, noSleep, false)
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]).toContain('CRITICAL')
    expect(h.sent[0]).toContain('supabase')
    expect(h.sent[0]).not.toContain('api-health-deep')
    expect(h.sent[0]).not.toContain('api-watchdog')
    h.set(() => new Response(deepBody(up), { status: 200 }), () => new Response(dogOk))
    await runOnce(env(kv), h.fn as never, 1010 * MIN, noSleep, false)
    expect(h.sent).toHaveLength(2)
    expect(h.sent[1]).toContain('RECOVERED')
    expect(h.sent[1]).toContain('supabase')
  })

  it('an already open api-health-deep alert recovers when Supabase is the cause', async () => {
    const kv = makeKv()
    const h = harness(() => new Response('x', { status: 502 }), () => new Response(dogOk))
    await runOnce(env(kv), h.fn as never, 1000 * MIN, noSleep, false)
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]).toContain('api-health-deep')
    h.set(stalled, () => new Response(dogOk))
    await runOnce(env(kv), h.fn as never, 1010 * MIN, noSleep, false)
    expect(h.sent.slice(1).join('\n')).toContain('RECOVERED')
    expect(h.sent.slice(1).join('\n')).toContain('supabase')
  })

  it('watchdog signal alone raises one supabase CRITICAL', async () => {
    const h = harness(() => new Response(deepBody(up)), () => new Response(dogDown))
    await runOnce(env(makeKv()), h.fn as never, 1000 * MIN, noSleep, false)
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]).toContain('supabase')
    expect(h.sent[0]).toContain('6 watchdog checks got no answer (timeout)')
  })

  it('deep probe timeout alerts as before, with no supabase message', async () => {
    const h = harness(() => { throw Object.assign(new Error('x'), { name: 'TimeoutError' }) }, () => new Response(dogOk))
    await runOnce(env(makeKv()), h.fn as never, 1000 * MIN, noSleep, false)
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]).toContain('api-health-deep')
    expect(h.sent[0]).not.toMatch(/supabase \(|\[CRITICAL\] supabase/)
  })

  it('503 with healthy Supabase checks still alerts api-health-deep', async () => {
    const h = harness(() => new Response(deepBody(up), { status: 503 }), () => new Response(dogOk))
    await runOnce(env(makeKv()), h.fn as never, 1000 * MIN, noSleep, false)
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]).toContain('api-health-deep')
  })

  it('old watchdog JSON without database and healthy deep: no alert', async () => {
    const h = harness(() => new Response(deepBody(up), { status: 200 }), () => new Response(dogOk))
    await runOnce(env(makeKv()), h.fn as never, 1000 * MIN, noSleep, false)
    expect(h.sent).toHaveLength(0)
  })

  it('renders a readable alert', async () => {
    const msg = formatMessage({ level: 'CRITICAL', name: 'supabase', reason: 'database: timeout, login (auth): timeout; 6 watchdog checks got no answer (timeout)', reminder: false, kind: 'supabase' }, 1000 * MIN, [])
    expect(msg).toContain('Supabase, which holds the database and logins')
    expect(hasGuide('supabase')).toBe(true)
    if (process.env.PRINT_MSG) console.log(msg)
  })
})

describe('applySupabase (pure)', () => {
  const r = (name: string, over: Partial<ProbeResult> = {}): ProbeResult => ({ name, critical: true, ok: true, reason: '', ...over })
  const deepFail = (body?: string, status = 503): ProbeResult => r('api-health-deep', { ok: false, reason: `status ${status}, expected 200`, kind: 'status', status, body })

  it('skips supabase when no body is readable and leaves results untouched', () => {
    expect(applySupabase([deepFail('<html>'), r('api-watchdog', { body: 'nope' })]).some((x) => x.name === 'supabase')).toBe(false)
    expect(applySupabase([r('api-health-deep'), r('api-watchdog')]).some((x) => x.name === 'supabase')).toBe(false)
  })

  it('handles bad shapes without throwing', () => {
    for (const b of ['null', '[]', '"x"', '{"checks":5}', '{"checks":{"supabase_db":7}}', '{"database":"yes"}', '']) {
      expect(() => applySupabase([deepFail(b), r('api-watchdog', { body: b })])).not.toThrow()
    }
    expect(watchdogSupabaseFailure('{"database":{"unresponsive":"true"}}')).toBe('')
    expect(deepSupabaseFailures('{"checks":{"supabase_db":{"ok":true}}}')).toEqual([])
  })

  it('marks deep ok only for a 503 with a failing Supabase check', () => {
    const out = applySupabase([deepFail(deepBody(down))])
    expect(out.find((x) => x.name === 'api-health-deep')!.ok).toBe(true)
    expect(out.find((x) => x.name === 'supabase')).toMatchObject({ ok: false, critical: true, kind: 'supabase', reason: 'database: timeout, login (auth): timeout' })
    expect(applySupabase([deepFail(deepBody(down), 502)]).find((x) => x.name === 'api-health-deep')!.ok).toBe(false)
    expect(applySupabase([deepFail(deepBody(up))]).find((x) => x.name === 'api-health-deep')!.ok).toBe(false)
    expect(applySupabase([deepFail(deepBody(up))]).find((x) => x.name === 'supabase')!.ok).toBe(true)
  })

  it('does not clear api-health-deep because of the watchdog signal alone', () => {
    const out = applySupabase([deepFail(deepBody(up)), r('api-watchdog', { body: dogDown })])
    expect(out.find((x) => x.name === 'api-health-deep')!.ok).toBe(false)
    expect(out.find((x) => x.name === 'supabase')!.ok).toBe(false)
  })

  it('truncates and sanitises copied text', () => {
    const long = 'A'.repeat(500) + '<script>'
    const body = JSON.stringify({ checks: { supabase_db: { ok: false, detail: long } } })
    const out = applySupabase([deepFail(body)]).find((x) => x.name === 'supabase')!
    expect(out.reason.length).toBeLessThan(80)
    expect(out.reason).not.toContain('<')
    const w = watchdogSupabaseFailure(JSON.stringify({ database: { unresponsive: true, blind: [], error: long } }))!
    expect(w.length).toBeLessThan(120)
  })
})
