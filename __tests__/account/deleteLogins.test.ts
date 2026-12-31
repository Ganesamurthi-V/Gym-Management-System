import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ running: 0, peak: 0, deleted: [] as string[], logged: [] as unknown[], logins: 13 }))

vi.mock('@/lib/api/withAuth', () => ({
  isValidUUID: () => true,
  apiError: (status: number, code: string) => ({ status, code }),
  apiSuccess: (data: unknown) => ({ status: 200, data }),
  withAuth: (_name: string, handler: (req: unknown, ctx: unknown) => unknown) => (req: unknown) => handler(req, {
    user: { id: 'owner', email: 'o@x.in' },
    gym: { id: 'g' },
    log: { error: (_m: string, meta: unknown) => { state.logged.push(meta) } },
    supabase: { from: () => ({ delete: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 'g' }], error: null }) }) }) }) }) },
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: (_c: string, opts?: { head?: boolean }) => ({
        eq: () => opts?.head
          ? Promise.resolve({ count: 0, error: null })
          : { not: () => ({ order: () => ({ range: async (from: number, to: number) => ({
              data: Array.from({ length: state.logins }, (_, i) => ({ auth_user_id: `u${i}` })).slice(from, Math.min(to + 1, from + 1000)), error: null,
            }) }) }) },
      }),
      delete: () => ({ eq: async () => ({ error: null }) }),
    }),
    auth: { admin: { deleteUser: async (id: string) => {
      state.running++
      state.peak = Math.max(state.peak, state.running)
      await new Promise(r => setImmediate(r))
      state.running--
      if (id === 'u3') throw new Error('network')
      if (id === 'u7') return { error: { message: 'gone wrong' } }
      state.deleted.push(id)
      return { error: null }
    } } },
  }),
}))
vi.mock('@upstash/redis', () => ({ Redis: class { del = async () => {} } }))
vi.mock('@/lib/auth/owner-registration', () => ({ ownerRegistrationIndexKey: (e: string) => e }))
vi.mock('@/lib/cache', () => ({ invalidatePattern: async () => {} }))
vi.mock('@/lib/account/delete-otp', () => ({ verifyDeleteOtp: async () => ({ ok: true }) }))

import { POST as deleteGym } from '@/app/api/account/delete-gym/route'
import { POST as deleteData } from '@/app/api/account/delete-data/route'

const call = (route: unknown) => (route as (r: NextRequest) => Promise<{ status: number; data: Record<string, unknown> }>)(
  new NextRequest('http://x', { method: 'POST', body: JSON.stringify({ token: '123456' }) }))

beforeEach(() => { state.running = 0; state.peak = 0; state.deleted = []; state.logged = []; state.logins = 13 })

describe('deleting member logins', () => {
  it('delete-gym: 5 at a time, a thrown call still reaches the owner login, which goes last', async () => {
    const res = await call(deleteGym)
    expect(res.data).toMatchObject({ loginDeleted: true, memberLoginsDeleted: 11, memberLoginsFailed: 2 })
    expect(state.peak).toBe(5)
    expect(state.deleted.at(-1)).toBe('owner')
    expect(state.logged).toEqual([{ memberAuthId: 'u3', message: 'network' }, { memberAuthId: 'u7', message: 'gone wrong' }])
  })

  it('delete-data: 5 at a time, failures counted, owner login kept', async () => {
    const res = await call(deleteData)
    expect(res.data).toEqual({ memberLoginsDeleted: 11, memberLoginsFailed: 2 })
    expect(state.peak).toBe(5)
    expect(state.deleted).not.toContain('owner')
  })

  it.each([['delete-gym', deleteGym], ['delete-data', deleteData]])('%s: reaches the logins past the first 1,000', async (_name, route) => {
    state.logins = 1_203
    expect((await call(route)).data).toMatchObject({ memberLoginsDeleted: 1_201, memberLoginsFailed: 2 })
    expect(state.deleted).toContain('u1202')
  })
})
