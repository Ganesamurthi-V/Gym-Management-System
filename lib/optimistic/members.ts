/**
 * Pure rules for optimistic changes to members, plus the drafts that keep what the owner typed
 * when a save started on one page fails after they have moved on.
 */
import { GymFlowAPIError } from '@/lib/api/client'
import { ActionError } from '@/lib/optimistic/errors'
import { patchById, upsertBy } from '@/lib/optimistic/core'
import { getDaysRemaining, getMemberStatus } from '@/lib/utils'
import type { Member, MemberWithStatus, Membership } from '@/types'

// ── Scopes ──────────────────────────────────────────────────────────────────

/** Changes shown on the members list. Every user of this scope passes a `MembersData`. */
export const MEMBERS_SCOPE = 'members'
export type MembersData = { rows: MemberListRow[]; total: number }

/** One member on the list. Every member of the gym is sent, so it carries only what the list reads. */
export type MemberListRow = Pick<
  MemberWithStatus,
  | 'id' | 'name' | 'phone' | 'member_number' | 'gender' | 'age' | 'pending_amount' | 'created_at'
  | 'status' | 'days_remaining' | 'join_date'
> & { latest_membership: Pick<Membership, 'plan' | 'category' | 'start_date' | 'end_date' | 'amount'> | null }

/** Changes shown on one member's pages. Every user of this scope passes a `MemberData`. */
export const memberScope = (id: string) => `member:${id}`
export type MemberData = { member: Member; memberships: Membership[] }

// ── Apply functions (idempotent) ────────────────────────────────────────────

export function removeMembers(data: MembersData, ids: string[]): MembersData {
  const rows = data.rows.filter((r) => !ids.includes(r.id))
  // Counted from the rows actually removed, so applying it to fresh server data changes nothing.
  return { rows, total: data.total - (data.rows.length - rows.length) }
}

export function patchMembers(data: MembersData, fieldsById: Record<string, Partial<MemberWithStatus>>): MembersData {
  return { ...data, rows: data.rows.map((r) => (fieldsById[r.id] ? { ...r, ...fieldsById[r.id] } : r)) }
}

export function renewMemberRow(data: MembersData, id: string, membership: Membership): MembersData {
  return {
    ...data,
    rows: patchById(data.rows, id, {
      latest_membership: membership,
      status: getMemberStatus(membership.end_date),
      days_remaining: getDaysRemaining(membership.end_date),
    }),
  }
}

/**
 * Put a renewal at the top of the history. A background poll can bring the saved row back (under
 * its real id) before the response does: a row we did not know at tap time with the same dates,
 * plan and amount is that row, so the placeholder is not added next to it.
 */
export function addRenewal(memberships: Membership[], row: Membership, knownIds: string[]): Membership[] {
  const arrived = memberships.some(
    (m) =>
      m.id !== row.id && !knownIds.includes(m.id) && m.plan === row.plan &&
      m.start_date === row.start_date && m.end_date === row.end_date && m.amount === row.amount,
  )
  // The page shows the last five.
  return arrived ? memberships : upsertBy(memberships, row).slice(0, 5)
}

/** The bulk update names the rows it could not save only inside its error text. */
export function failedIdsFrom(message: string, ids: string[]): string[] {
  return ids.filter((id) => message.includes(id))
}

/** The server takes at most this many members in one bulk request. */
export const BULK_GROUP = 200

/**
 * Sends a long list in groups, one after the other, and returns the ids that were not saved with the reason
 * of the first group that failed. The groups after it are not tried: the cause is usually the connection.
 * Throws when nothing at all was saved, so the whole change is undone like any other failed one.
 */
export async function inGroups<R extends { id: string }>(
  rows: R[],
  send: (group: R[]) => Promise<string[]>,
): Promise<{ failed: string[]; reason: unknown }> {
  const failed: string[] = []
  for (let i = 0; i < rows.length; i += BULK_GROUP) {
    try {
      failed.push(...await send(rows.slice(i, i + BULK_GROUP)))
    } catch (reason) {
      const rest = rows.slice(i).map((r) => r.id)
      if (failed.length + rest.length === rows.length) throw reason
      return { failed: [...failed, ...rest], reason }
    }
  }
  return { failed, reason: null }
}

export function namesList(names: string[]): string {
  return names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
}

/** One request for a change that two scopes show. */
export function once<T>(fn: () => Promise<T>): () => Promise<T> {
  let result: Promise<T> | undefined
  return () => (result ??= fn())
}

/** Plain words for a failed request. Browser internals ("Failed to fetch") are never shown. */
export function plainError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof ActionError) return err.message
  if (err instanceof GymFlowAPIError) return err.code === 'UNKNOWN' ? fallback : err.message
  if (err instanceof TypeError) return 'Could not connect. Check your internet and try again.'
  return fallback
}

// ── Drafts ──────────────────────────────────────────────────────────────────
// Module level: they outlive the page that was left while its save was still running.

export const editDrafts = new Map<string, { form: Record<string, string>; error: string }>()

export const renewDrafts = new Map<string, { form: Record<string, string>; error: string }>()

/** The Idempotency-Key slot per member, so a retry after leaving the page reuses the same key. */
export const renewSlots = new Map<string, { current: { fingerprint: string; key: string } | null }>()

export const bulkDraft: {
  saving: boolean
  edits: Record<string, Record<string, string>>
  selected: string[]
  error: string
} = { saving: false, edits: {}, selected: [], error: '' }
