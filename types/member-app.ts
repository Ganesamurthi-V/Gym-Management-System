/**
 * types/member-app.ts
 *
 * Canonical types for the Member App Management module (Owner Portal).
 *
 * The module manages the separate `gymflow-member/` application. The database
 * bridge is the `members` table: `auth_user_id` (portal identity) and
 * `member_code`.
 *
 * PRIVACY CONTRACT — these types deliberately omit, and no consumer may add:
 *   WhatsApp message IDs, delivery receipt codes, API payloads or HTTP status
 *   codes, JWT/session tokens, browser/OS/IP/geolocation, device fingerprints,
 *   and webhook or queue internal IDs.
 */

import type { GamificationSettings, LeaderboardBoard, LeaderboardRow } from '@/lib/gamification/types'

// ─────────────────────────────────────────────────────────────────────────────
// Section 2 — Member Portal Management
// ─────────────────────────────────────────────────────────────────────────────

export type PortalStatus = 'enabled' | 'disabled' | 'not_invited'

export type InvitationStatus =
  | 'not_sent'
  | 'pending'
  | 'delivered'
  | 'activated'
  | 'expired'

export interface MemberPortalRow {
  memberId: string
  memberName: string
  memberNumber: number
  phone: string
  portalStatus: PortalStatus
  invitationStatus: InvitationStatus
  /** ISO datetime */
  lastLogin: string | null
  /** Access suspended by the owner; independent of portalStatus. */
  suspended?: boolean
}

export type MemberRowAction =
  | 'enable_portal'
  | 'disable_portal'
  | 'send_invitation'
  | 'resend_invitation'
  | 'suspend_access'
  | 'reactivate_access'
  | 'reset_password'
  | 'force_logout'

export type MemberBulkAction =
  | 'bulk_enable_portal'
  | 'bulk_send_invitation'
  | 'bulk_suspend'
  | 'bulk_export'

// ─────────────────────────────────────────────────────────────────────────────
// Section 4 — Member Activity
// ─────────────────────────────────────────────────────────────────────────────

export type MemberActivityType =
  | 'portal_activated'
  | 'logged_in'
  | 'password_reset'
  | 'membership_renewed'
  | 'membership_expired'
  | 'invitation_resent'
  | 'portal_disabled'
  | 'portal_enabled'

// ─────────────────────────────────────────────────────────────────────────────
// Section 7 — Gamification
// ─────────────────────────────────────────────────────────────────────────────

/** One "prize awarded" record (`gamification_awards`), with the member's name resolved. */
export interface GamificationAward {
  id: string
  memberId: string
  memberName: string
  board: LeaderboardBoard
  /** The rolling window the prize was for, 'YYYY-MM-DD..YYYY-MM-DD'. */
  periodLabel: string
  prize: string
  /** ISO datetime */
  awardedAt: string
}

export interface GamificationSummary {
  totalXpEarned: number
  badgesUnlocked: number
  /** Members whose streak is above 0. */
  activeStreaks: number
  /** Members with at least one attended day in the rolling last 7 days. */
  checkedInLast7Days: number
  /** The gym's saved rules, or the defaults when it has never saved any. */
  settings: GamificationSettings
  /** Most recent first. Covers the current periods and the "Recently awarded" list. */
  awards: GamificationAward[]
  /**
   * `period_label` of the current rolling window per prize board, computed on
   * the server so the panel and the award action agree on which period "now" is.
   */
  periods: { week: string; month: string }
}

/** Result of saving gamification settings: the saved settings come back so the panel need not wait for a refresh. */
export interface GamificationSettingsResult extends ActionResult {
  settings?: GamificationSettings
}

export interface GamificationAwardResult extends ActionResult {
  award?: GamificationAward
}

// ─────────────────────────────────────────────────────────────────────────────
// Aggregate payload passed from the Server Component to the client root
// ─────────────────────────────────────────────────────────────────────────────

export interface MemberAppData {
  portalRows: MemberPortalRow[]
  gamification: GamificationSummary
  /** Server-rendered first page of the default board (last 7 days); the panel polls from there. */
  leaderboard: LeaderboardRow[]
}

/** Result shape returned by every mock/real mutation in the service layer. */
export interface ActionResult {
  success: boolean
  message: string
  /** Invitation record/token exists even if external delivery was not confirmed. */
  invitationCreated?: boolean
  /** True only when WhatsApp accepted the send request. */
  whatsappSent?: boolean
}
