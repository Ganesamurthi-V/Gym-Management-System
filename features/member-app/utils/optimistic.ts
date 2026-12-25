/**
 * features/member-app/utils/optimistic.ts
 *
 * The pure `apply` functions behind the Member App page's optimistic updates. Each sets
 * absolute values, so applying one twice (a poll can already carry the change) is harmless.
 */

import { ActionError } from '@/lib/optimistic/errors'
import { removeById, upsertBy } from '@/lib/optimistic/core'
import type { ActionResult, MemberPortalRow, MemberRowAction } from '@/types/member-app'
import type { OwnerEvent } from '../hooks/useGymEvents'

/** These server actions report failure as `message`, not `error`. */
export function unwrapMessage<R extends ActionResult>(result: R): R {
  if (result.success) return result
  throw new ActionError(result.message)
}

/** Only the named fields of the stored settings, so one card's save never overwrites another's. */
export function pickKeys<T extends object>(source: T, keys: object): Partial<T> {
  const out: Partial<T> = {}
  for (const key of Object.keys(keys) as Array<keyof T>) out[key] = source[key]
  return out
}

// ─── Portal rows ─────────────────────────────────────────────────────────────

/** `saving` / `sending` mark a row whose change has not been confirmed yet. */
export type PortalRow = MemberPortalRow & { busy?: 'saving' | 'sending' }

/** What the row looks like once the server has done `action` (see toPortalStatus in the service). */
function afterAction(row: MemberPortalRow, action: MemberRowAction): Partial<MemberPortalRow> {
  switch (action) {
    case 'enable_portal':     return { portalStatus: 'enabled', suspended: false }
    case 'send_invitation':
    case 'resend_invitation': return { portalStatus: 'enabled', invitationStatus: 'pending' }
    case 'suspend_access':    return { portalStatus: 'disabled', suspended: true }
    case 'reactivate_access':
      return { portalStatus: row.invitationStatus === 'not_sent' ? 'not_invited' : 'enabled', suspended: false }
    default: return {}
  }
}

export function applyRowAction(rows: PortalRow[], memberIds: string[], action: MemberRowAction): PortalRow[] {
  return rows.map(r => (memberIds.includes(r.memberId) ? { ...r, ...afterAction(r, action), busy: undefined } : r))
}

export function markBusy(rows: PortalRow[], memberIds: string[], busy: PortalRow['busy']): PortalRow[] {
  return rows.map(r => (memberIds.includes(r.memberId) ? { ...r, busy } : r))
}

// ─── Events ──────────────────────────────────────────────────────────────────

export interface Completion {
  memberId: string
  memberName: string
  memberPhone: string | null
  completedAt: string
  xpAwarded: number
  rewardText: string | null
  rewardGivenAt: string | null
  saving?: boolean
}

export type EventRow = OwnerEvent & { saving?: boolean }

export interface EventsData {
  events: EventRow[]
  /** Who completed each event, for the ones that have been opened. */
  completions: Record<string, Completion[]>
}

export function patchEvent(data: EventsData, id: string, fields: Partial<EventRow>): EventsData {
  return { ...data, events: data.events.map(e => (e.id === id ? { ...e, ...fields } : e)) }
}

export function upsertEvent(data: EventsData, row: EventRow): EventsData {
  return { ...data, events: upsertBy(data.events, row) }
}

export function removeEvent(data: EventsData, id: string): EventsData {
  return { ...data, events: removeById(data.events, id) }
}

/** The server pauses, rather than deletes, an event that members have completed. */
export function deleteEvent(data: EventsData, id: string, mode: 'deleted' | 'deactivated'): EventsData {
  return mode === 'deleted' ? removeEvent(data, id) : patchEvent(data, id, { isActive: false, saving: false })
}

/** Stamps one reward as handed over and recounts the event's "to hand over" badge from the list. */
export function giveReward(data: EventsData, eventId: string, memberId: string, at: string, saving = false): EventsData {
  const list = data.completions[eventId]
  if (!list) return data
  const next = list.map(c => (c.memberId === memberId ? { ...c, rewardGivenAt: at, saving } : c))
  return patchEvent(
    { ...data, completions: { ...data.completions, [eventId]: next } },
    eventId,
    { pendingRewardCount: next.filter(c => c.rewardText && !c.rewardGivenAt).length },
  )
}
