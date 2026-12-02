/**
 * features/member-app/utils/appStatus.ts
 *
 * Pure rules for the owner Member App page: one plain-language status per
 * member (replacing the overlapping portal + invitation columns), "last
 * opened" wording, duplicate-phone hints and the summary counts.
 */

import type { MemberPortalRow } from '@/types/member-app'
import type { BadgeTone } from '../components/ui'

export type AppUseStatus = 'using' | 'invited' | 'not_invited' | 'blocked'

export const APP_USE_LABEL: Record<AppUseStatus, string> = {
  using: 'Using the app',
  invited: 'Invited, not joined',
  not_invited: 'Not invited',
  blocked: 'Blocked',
}

export const APP_USE_TONE: Record<AppUseStatus, BadgeTone> = {
  using: 'green',
  invited: 'amber',
  not_invited: 'slate',
  blocked: 'red',
}

export function appUseStatus(row: MemberPortalRow): AppUseStatus {
  if (row.suspended || row.portalStatus === 'disabled') return 'blocked'
  if (row.invitationStatus === 'activated') return 'using'
  if (row.invitationStatus === 'pending' || row.invitationStatus === 'delivered' || row.invitationStatus === 'expired') {
    return 'invited'
  }
  return 'not_invited'
}

const IST_OFFSET_MS = 330 * 60_000
const DAY_MS = 86_400_000

/** Calendar day number in IST (no DST), so "Today" never follows the server or browser zone. */
function istDay(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS)
}

export function lastOpenedText(lastLogin: string | null, now: Date): string {
  if (!lastLogin) return 'Never'
  const t = new Date(lastLogin).getTime()
  if (Number.isNaN(t)) return 'Never'
  const diff = istDay(now.getTime()) - istDay(t)
  if (diff <= 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  if (diff < 30) return `${diff} days ago`
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
}

export function duplicatePhones(rows: MemberPortalRow[]): Set<string> {
  const seen = new Set<string>()
  const dupes = new Set<string>()
  for (const row of rows) {
    const phone = row.phone?.trim()
    if (!phone) continue
    if (seen.has(phone)) dupes.add(phone)
    else seen.add(phone)
  }
  return dupes
}

export interface AppSummary {
  total: number
  using: number
  invited: number
  notInvited: number
  blocked: number
  usedThisWeek: number
}

export function summarise(rows: MemberPortalRow[], now: Date = new Date()): AppSummary {
  const weekAgo = now.getTime() - 7 * DAY_MS
  const summary: AppSummary = { total: rows.length, using: 0, invited: 0, notInvited: 0, blocked: 0, usedThisWeek: 0 }
  for (const row of rows) {
    const status = appUseStatus(row)
    if (status === 'using') summary.using++
    else if (status === 'invited') summary.invited++
    else if (status === 'not_invited') summary.notInvited++
    else summary.blocked++
    if (row.lastLogin && new Date(row.lastLogin).getTime() >= weekAgo) summary.usedThisWeek++
  }
  return summary
}
