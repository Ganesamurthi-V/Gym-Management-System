import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({
  rate: vi.fn(),
  gym: vi.fn(),
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/monitoring/alert', () => ({ reportAlertInBackground: () => {} }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }),
}))
vi.mock('@/lib/supabase/queries', () => ({ getGymForUser: h.gym }))
vi.mock('@/lib/rateLimit', () => ({ checkRateLimit: h.rate, ROUTE_LIMITS: { DEFAULT: 30 } }))
vi.mock('@/lib/logger', () => ({ apiLogger: () => ({ start() {}, end() {}, summary() {}, error() {} }) }))

import { withAuth } from '@/lib/api/withAuth'

const call = () => withAuth('R', async () => NextResponse.json({}))(new NextRequest('http://localhost/api/x'))

beforeEach(() => {
  h.rate.mockReset().mockResolvedValue({ allowed: true })
  h.gym.mockReset().mockResolvedValue({ id: 'g', name: 'G' })
})

describe('withAuth rate limit and gym lookup', () => {
  it('starts the gym lookup without waiting for the rate limiter', async () => {
    let release!: (v: { allowed: boolean }) => void
    h.rate.mockReturnValue(new Promise(r => { release = r }))
    const res = call()
    await vi.waitFor(() => expect(h.gym).toHaveBeenCalledTimes(1))
    release({ allowed: true })
    expect((await res).status).toBe(200)
  })

  it('answers 429 even when the gym lookup fails', async () => {
    h.rate.mockResolvedValue({ allowed: false })
    h.gym.mockRejectedValue(new Error('db down'))
    expect((await call()).status).toBe(429)
  })

  it('answers 429 before 404 and before 403', async () => {
    h.rate.mockResolvedValue({ allowed: false })
    h.gym.mockResolvedValue(null)
    expect((await call()).status).toBe(429)
    h.gym.mockResolvedValue({ id: 'g', name: 'G', is_active: false })
    expect((await call()).status).toBe(429)
  })

  it('answers 404 for no gym and 500 for a failed lookup', async () => {
    h.gym.mockResolvedValue(null)
    expect((await call()).status).toBe(404)
    h.gym.mockRejectedValue(new Error('db down'))
    expect((await call()).status).toBe(500)
  })
})
