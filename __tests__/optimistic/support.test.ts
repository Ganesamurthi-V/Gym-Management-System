import { describe, expect, it } from 'vitest'
import { addPendingTicket, removeSupportRows, type SupportData, type SupportTicket } from '@/components/support/supportState'
import { tempId } from '@/lib/optimistic/core'

const ticket = (over: Partial<SupportTicket>): SupportTicket => ({
  id: 't1', gym_id: 'g', subject: 'QR', message: 'does not scan', type: 'bug', status: 'open',
  created_at: '2026-12-23T10:00:00.000Z', resolved_at: null, ...over,
})

const data: SupportData = {
  messages: [{ id: 'm1', gym_id: 'g', subject: 's', body: 'b', type: 'info', read_at: null, created_at: '2026-12-01T00:00:00Z' }],
  tickets: [ticket({ id: 'done', status: 'resolved' })],
}

describe('support optimistic rules', () => {
  it('removes only the rows chosen at tap time', () => {
    const next = removeSupportRows(data, 'support_tickets', ['done'])
    expect(next.tickets).toEqual([])
    expect(next.messages).toBe(data.messages)
    expect(removeSupportRows(next, 'support_tickets', ['done'])).toEqual(next)
  })

  it('adds a sending ticket once', () => {
    const pending = ticket({ id: tempId() })
    const once = addPendingTicket(data, pending)
    expect(once.tickets.map((t) => t.id)).toEqual([pending.id, 'done'])
    expect(addPendingTicket(once, pending)).toBe(once)
  })

  it('does not duplicate a ticket a poll already delivered', () => {
    const polled = { ...data, tickets: [ticket({ id: 'real', created_at: '2026-12-23T10:00:01.000Z' })] }
    expect(addPendingTicket(polled, ticket({ id: tempId() }))).toBe(polled)
  })

  it('still shows a repeat of an old ticket', () => {
    const old = { ...data, tickets: [ticket({ id: 'real', created_at: '2026-12-01T00:00:00.000Z' })] }
    expect(addPendingTicket(old, ticket({ id: tempId() })).tickets).toHaveLength(2)
  })
})
