import { isTempId } from '@/lib/optimistic/core'

// Shared by the support page lists and the ticket form, framework-free so it is unit tested.

export const SUPPORT_SCOPE = 'support'

export type AdminMessage = {
  id: string
  gym_id: string
  subject: string
  body: string
  type: string
  read_at: string | null
  created_at: string
}

export type SupportTicket = {
  id: string
  gym_id: string
  subject: string
  message: string
  type: string
  status: string
  created_at: string
  resolved_at: string | null
}

export type SupportData = { messages: AdminMessage[]; tickets: SupportTicket[] }

export type SupportTable = 'admin_messages' | 'support_tickets'

/** Remove exactly the rows that were on screen at tap time, so a later arrival is never hidden. */
export function removeSupportRows(data: SupportData, table: SupportTable, ids: string[]): SupportData {
  const gone = new Set(ids)
  return table === 'admin_messages'
    ? { ...data, messages: data.messages.filter((m) => !gone.has(m.id)) }
    : { ...data, tickets: data.tickets.filter((t) => !gone.has(t.id)) }
}

/** The server clock and the phone clock can disagree by a little. */
const CLOCK_SKEW_MS = 2 * 60_000

/**
 * Show a ticket that is still being sent. A background poll can deliver the saved copy while the
 * request is still open, so the placeholder is left out when the same ticket is already there.
 */
export function addPendingTicket(data: SupportData, ticket: SupportTicket): SupportData {
  const sentAt = Date.parse(ticket.created_at) - CLOCK_SKEW_MS
  const there = data.tickets.some(
    (t) =>
      t.id === ticket.id ||
      (!isTempId(t.id) &&
        t.status === 'open' &&
        t.subject === ticket.subject &&
        t.message === ticket.message &&
        t.type === ticket.type &&
        Date.parse(t.created_at) >= sentAt),
  )
  return there ? data : { ...data, tickets: [ticket, ...data.tickets] }
}
