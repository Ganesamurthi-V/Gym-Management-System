import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/api/withAuth', async () => {
  const { NextResponse } = await import('next/server')
  return {
    apiError: (status: number, code: string, message: string) => NextResponse.json({ success: false, error: { code, message } }, { status }),
    apiSuccess: (data: unknown) => NextResponse.json({ success: true, data }),
  }
})
vi.mock('@/lib/push/config', () => ({ isPushConfigured: () => true }))
const run = vi.fn(async (..._args: unknown[]) => ({ considered: 0, queued: 0 }))
vi.mock('@/lib/push/daily', () => ({ runPushSlot: (...a: unknown[]) => run(...a) }))

import { NextRequest } from 'next/server'
import { POST } from '@/app/api/cron/push/[slot]/route'

const call = (slot: string, headers: Record<string, string> = {}) =>
  POST(new NextRequest(`http://localhost/api/cron/push/${slot}`, { method: 'POST', headers }), { params: Promise.resolve({ slot }) })
const auth = { 'x-cron-secret': 'secret' }

describe('POST /api/cron/push/[slot]', () => {
  const env = { ...process.env }
  beforeEach(() => { run.mockClear(); process.env.CRON_SECRET = 'secret'; delete process.env.PUSH_EVENING_ENABLED })
  afterEach(() => { process.env = { ...env }; vi.useRealTimers() })

  it('401 without a secret or signature', async () => {
    expect((await call('evening')).status).toBe(401)
    expect((await call('evening', { 'x-cron-secret': 'wrong' })).status).toBe(401)
  })

  it('404 for an unknown slot', async () => {
    expect((await call('night', auth)).status).toBe(404)
  })

  it('skipped when the flag is off, for every slot', async () => {
    for (const slot of ['morning', 'body', 'goal', 'leaderboard', 'evening']) {
      const res = await call(slot, auth)
      expect(res.status).toBe(200)
      expect((await res.json()).data).toEqual({ skipped: true })
    }
    expect(run).not.toHaveBeenCalled()
  })

  it('skipped outside the slot window even when enabled', async () => {
    process.env.PUSH_EVENING_ENABLED = 'true'
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-02T03:30:00Z')) // 09:00 IST
    const res = await call('evening', auth)
    expect((await res.json()).data).toMatchObject({ skipped: true, reason: 'outside_window' })
    expect(run).not.toHaveBeenCalled()
  })

  it('runs the slot inside its window', async () => {
    process.env.PUSH_EVENING_ENABLED = 'true'
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-02T14:30:00Z')) // 20:00 IST
    const res = await call('evening', auth)
    expect((await res.json()).data).toEqual({ considered: 0, queued: 0 })
    expect(run).toHaveBeenCalledWith('evening', expect.any(Date))
  })

  it('500 when the run fails', async () => {
    process.env.PUSH_EVENING_ENABLED = 'true'
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-02T02:30:00Z')) // 08:00 IST
    run.mockRejectedValueOnce(new Error('boom'))
    expect((await call('morning', auth)).status).toBe(500)
  })
})
