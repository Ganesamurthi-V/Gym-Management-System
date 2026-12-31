import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../app/api/admin/gyms/[id]/subscription/activate/route'

const db = vi.hoisted(() => ({ gym: {} as Record<string, unknown>, update: vi.fn(), rpc: vi.fn() }))

vi.mock('@/lib/auth', () => ({ verifyRequestAuth: async () => true }))
vi.mock('@/lib/supabase-admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: db.gym, error: null }) }) }),
      update: (values: unknown) => {
        db.update(values)
        return { eq: async () => ({ error: null }) }
      },
    }),
    rpc: db.rpc,
  }),
}))

const activate = (plan: string) =>
  POST(
    new NextRequest('http://localhost/activate', { method: 'POST', body: JSON.stringify({ plan }) }),
    { params: Promise.resolve({ id: '00000000-0000-0000-0000-000000000001' }) },
  )

const gym = (plan_type: string, subscription_status: string, subscription_ends_at: string | null = null) => {
  db.gym = { plan_type, subscription_status, subscription_ends_at, trial_ends_at: null }
}

describe('activate route and the Lifetime plan', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each(['monthly', 'yearly'])('refuses %s on an active lifetime gym without writing', async plan => {
    gym('lifetime', 'active')
    const res = await activate(plan)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'This gym is already on the Lifetime plan' })
    expect(db.update).not.toHaveBeenCalled()
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it('allows another plan on an expired lifetime gym', async () => {
    gym('lifetime', 'expired')
    expect((await activate('monthly')).status).toBe(200)
    expect(db.update).toHaveBeenCalledWith(expect.objectContaining({ plan_type: 'monthly' }))
  })

  it('adds a year on top of the time left on a running monthly plan', async () => {
    const end = new Date()
    end.setDate(end.getDate() + 10)
    gym('monthly', 'active', end.toISOString())
    const res = await activate('yearly')
    expect(res.status).toBe(200)
    end.setFullYear(end.getFullYear() + 1)
    expect((await res.json()).subscription_ends_at).toBe(end.toISOString())
  })

  it('allows lifetime on an active lifetime gym', async () => {
    gym('lifetime', 'active')
    expect((await activate('lifetime')).status).toBe(200)
  })
})
