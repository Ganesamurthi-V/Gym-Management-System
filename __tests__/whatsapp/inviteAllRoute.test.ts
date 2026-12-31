/** POST /api/member-app/invite-all: one read of the waiting invitations, then a bulk insert. */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  members: [] as any[],
  waiting: [] as any[],
  queueError: null as { message: string } | null,
  enqueue: vi.fn(),
  kick: vi.fn(async () => true),
}))

/** Every filter is recorded and ignored: each table answers with its fixture, one page at a time. */
function makeDb(filters: unknown[][] = []) {
  return {
    filters,
    from(table: string) {
      let range: [number, number] = [0, 999]
      const q: any = {
        select: () => q,
        eq: (c: string, v: unknown) => { filters.push([table, c, v]); return q },
        in: (c: string, v: unknown) => { filters.push([table, c, v]); return q },
        order: () => q,
        range: (a: number, b: number) => { range = [a, b]; return q },
        then: (resolve: (v: any) => void) => {
          if (table === 'whatsapp_send_queue' && h.queueError) return resolve({ data: null, error: h.queueError })
          const rows = table === 'members' ? h.members : h.waiting
          resolve({ data: rows.slice(range[0], range[1] + 1), error: null })
        },
      }
      return q
    },
  }
}

const admin = makeDb()

vi.mock('@/lib/api/withAuth', () => ({
  withAuth: (_name: string, handler: any) => () =>
    handler({}, { gym: { id: 'gym-1', name: 'Iron Temple', plan_type: 'pro' }, supabase: makeDb(), log: { error: vi.fn() } }),
  apiSuccess: (data: unknown) => ({ success: true, data }),
  apiError: (status: number, code: string) => ({ success: false, status, code }),
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin }))
vi.mock('@/lib/whatsapp/gymGate', () => ({ isWhatsAppEnabledForGym: async () => true }))
vi.mock('@/lib/member/memberAppAccess', () => ({
  gymMayManageMemberApp: () => true,
  splitMemberAppEligible: async (_db: unknown, _gym: unknown, ids: string[]) => ({ allowed: ids, skipped: 0 }),
  MEMBER_APP_NOT_INCLUDED_MESSAGE: 'no',
}))
vi.mock('@/lib/whatsapp/queue', () => ({
  enqueueSends: (...a: unknown[]) => h.enqueue(...a),
  kickDrain: h.kick,
  BATCH_SIZE: 100,
  DRAIN_INTERVAL_MINUTES: 5,
}))

import { POST } from '@/app/api/member-app/invite-all/route'

const invite = () => (POST as any)()

beforeEach(() => {
  h.members = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id, phone: '9876543210', invitation_status: 'not_sent' }))
  h.waiting = []
  h.queueError = null
  h.enqueue.mockReset().mockImplementation(async (_db, params: unknown[]) => params.map(() => true))
  h.kick.mockClear()
  admin.filters.length = 0
})

describe('invite-all', () => {
  it('skips members whose invitation is already waiting and queues the rest in one call', async () => {
    h.waiting = [{ member_id: 'b' }]
    h.enqueue.mockImplementation(async (_db, params: unknown[]) => params.map((_p, i) => i !== 2))

    const res = await invite()

    expect(h.enqueue).toHaveBeenCalledTimes(1)
    expect(h.enqueue.mock.calls[0][1].map((p: any) => p.memberId)).toEqual(['a', 'c', 'd'])
    expect(h.enqueue.mock.calls[0][1][0]).toEqual({
      gymId: 'gym-1', memberId: 'a', templateName: 'member_app_invitation',
      context: { phone: '9876543210', gymName: 'Iron Temple', memberName: 'a', gymId: 'gym-1' },
      cycleKey: 'member_app_invitation:a', logRowId: null,
    })
    expect(res.data).toMatchObject({ queued: 2, alreadyQueued: 2, estimatedMinutes: 5 })
    expect(admin.filters).toContainEqual(['whatsapp_send_queue', 'gym_id', 'gym-1'])
    expect(h.kick).toHaveBeenCalledTimes(1)
  })

  it('queues nothing when the queue cannot be read', async () => {
    h.queueError = { message: 'boom' }
    expect(await invite()).toEqual({ success: false, status: 500, code: 'FETCH_FAILED' })
    expect(h.enqueue).not.toHaveBeenCalled()
  })
})
