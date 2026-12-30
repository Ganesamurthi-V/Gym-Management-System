/**
 * features/member-app/services/memberAppService.ts
 *
 * Production service layer for the Member App Management module.
 * Sections retained: Portal Access, Gamification.
 * Removed: Overview, Invitations, Activity, Logins, Templates, Analytics, Maintenance, Settings.
 */

import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { leaderboardRpcArgs, mapLeaderboard } from '@/lib/gamification/mapLeaderboard'
import { GAMIFICATION_SETTINGS_COLUMNS, normalizeSettings } from '@/lib/gamification/settings'
import type { GamificationSettings, LeaderboardBoard, LeaderboardRow } from '@/lib/gamification/types'
import { OWNER_BOARD_LIMIT, awardPeriodLabel, mapAward } from '@/features/member-app/utils/gamificationConfig'
import type {
  GamificationAward,
  GamificationSummary,
  InvitationStatus,
  MemberAppData,
  MemberPortalRow,
  Paginated,
} from '@/types/member-app'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function toPortalStatus(row: { portal_enabled: boolean; portal_suspended: boolean; invitation_status: string }): 'enabled' | 'disabled' | 'not_invited' {
  if (!row.portal_enabled && row.invitation_status === 'not_sent') return 'not_invited'
  if (!row.portal_enabled || row.portal_suspended) return 'disabled'
  return 'enabled'
}

function toInvitationStatus(raw: string): InvitationStatus {
  const valid: InvitationStatus[] = ['not_sent', 'pending', 'delivered', 'activated', 'expired']
  return valid.includes(raw as InvitationStatus) ? (raw as InvitationStatus) : 'not_sent'
}

function isoDate(d: string | null): string | null {
  return d ? new Date(d).toISOString().slice(0, 10) : null
}

// ─── Section 2 — Member Portal Management ────────────────────────────────────

export async function getMemberPortalRows(gymId: string): Promise<MemberPortalRow[]> {
  const supabase = await createClient()

  // Every member: the page's totals are counted from these rows. A failed read throws to error.tsx.
  const data = await fetchAllRows<{
    id: string
    name: string
    member_number: number
    phone: string
    portal_enabled: boolean
    portal_suspended: boolean
    invitation_status: string
    portal_activated_at: string | null
    last_portal_login: string | null
  }>((from, to) => supabase
    .from('members')
    .select('id, name, member_number, phone, portal_enabled, portal_suspended, invitation_status, portal_activated_at, last_portal_login')
    .eq('gym_id', gymId)
    .order('created_at', { ascending: false })
    .order('id')
    .range(from, to))

  return data.map(row => ({
    memberId: row.id,
    memberName: row.name,
    memberNumber: row.member_number,
    phone: row.phone,
    portalStatus: toPortalStatus(row),
    invitationStatus: toInvitationStatus(row.invitation_status),
    activatedOn: isoDate(row.portal_activated_at),
    lastLogin: row.last_portal_login ?? null,
    suspended: row.portal_suspended,
  }))
}

export async function getMemberPortalPage(
  gymId: string,
  page = 1,
  pageSize = 10,
): Promise<Paginated<MemberPortalRow>> {
  const supabase = await createClient()
  const from = (page - 1) * pageSize
  const to = from + pageSize - 1

  const { data, count, error } = await supabase
    .from('members')
    .select('id, name, member_number, phone, portal_enabled, portal_suspended, invitation_status, portal_activated_at, last_portal_login', { count: 'exact' })
    .eq('gym_id', gymId)
    .order('created_at', { ascending: false })
    .range(from, to)

  if (error || !data) return { rows: [], total: 0, page, pageSize }

  const rows: MemberPortalRow[] = data.map(row => ({
    memberId: row.id,
    memberName: row.name,
    memberNumber: row.member_number,
    phone: row.phone,
    portalStatus: toPortalStatus(row),
    invitationStatus: toInvitationStatus(row.invitation_status),
    activatedOn: isoDate(row.portal_activated_at),
    lastLogin: row.last_portal_login ?? null,
    suspended: row.portal_suspended,
  }))

  return { rows, total: count ?? 0, page, pageSize }
}

// ─── Section 7 — Gamification (computed from attendance + memberships) ────────

/**
 * One owner leaderboard read.
 *
 * The RPC takes no gym id: it derives the gym from the signed-in owner, so a
 * forged id cannot read another gym (the old `(p_gym_id, p_limit)` signature
 * trusted whatever was passed).
 *
 * Wrapped in React `cache()` (keyed by board + limit) so two callers in the
 * same render share one RPC (PostgREST latency grows with concurrent requests —
 * a five-query overview once measured ~831ms against ~500ms for three).
 */
const getBoard = cache(async (board: LeaderboardBoard, limit: number): Promise<LeaderboardRow[]> => {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_gym_leaderboard', leaderboardRpcArgs(board, limit))
  if (error) return []
  return mapLeaderboard(data)
})

/** Whole-gym aggregates (XP, badges, streaks) are summed from this board. */
const SUMMARY_BOARD_LIMIT = 200

/**
 * Badge count as the owner panel has always shown it. The RPC no longer
 * returns a `badges` column (achievements moved to `member_achievements`), so
 * the six legacy badges are re-derived here from the same row — now from
 * attended DAYS, not session rows.
 */
function legacyBadgeCount(row: LeaderboardRow): number {
  let badges = 0
  if (row.totalDays >= 1) badges++    // First Check-in
  if (row.daysLast7 >= 5) badges++    // Week Warrior
  if (row.daysLast30 >= 10) badges++  // Month Hustler
  if (row.totalDays >= 25) badges++   // Dedicated
  if (row.totalDays >= 50) badges++   // Consistency King
  if (row.totalDays >= 100) badges++  // Century Club
  return badges
}

/**
 * The gym's gamification rules. A missing row means "never customised" and
 * yields the defaults; so does a failed read, because the panel must still
 * render (and the save action re-validates everything anyway).
 *
 * NOT cached in Redis: `leaderboards_enabled` decides whether members see the
 * board at all, and a cached copy would keep showing the old toggle position
 * after a save. One primary-key lookup per page load is the price.
 */
export async function getGamificationSettings(gymId: string): Promise<GamificationSettings> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('gym_gamification_settings')
    .select(GAMIFICATION_SETTINGS_COLUMNS)
    .eq('gym_id', gymId)
    .maybeSingle()

  return normalizeSettings(error ? null : data)
}

/** Enough to cover both current periods plus the "Recently awarded" list. */
const AWARDS_LIMIT = 20

/**
 * `gamification_awards` has TWO foreign keys to members (the plain one and the
 * same-gym composite), so the embed must name the constraint or PostgREST
 * answers PGRST201 "more than one relationship".
 */
const AWARD_COLUMNS =
  'id, member_id, board, period_label, prize, awarded_at, member:members!fk_gamification_awards_member_same_gym(name)'

export async function getGamificationAwards(gymId: string): Promise<GamificationAward[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('gamification_awards')
    .select(AWARD_COLUMNS)
    .eq('gym_id', gymId)
    .order('awarded_at', { ascending: false })
    .limit(AWARDS_LIMIT)

  if (error || !data) return []
  return (data as unknown[]).map(mapAward).filter((a): a is GamificationAward => a !== null)
}

/**
 * Gamification payload for the owner panel: gym-wide stats from the all-time
 * board, the saved rules, and the prize records.
 *
 * The stats come from the top 200 by XP. Every board row carries the member's
 * streak and last-7-days count, so one RPC answers all four stat cards.
 */
export async function getGamificationSummary(gymId: string): Promise<GamificationSummary> {
  const [rows, settings, awards] = await Promise.all([
    getBoard('all', SUMMARY_BOARD_LIMIT),
    getGamificationSettings(gymId),
    getGamificationAwards(gymId),
  ])

  let totalXp = 0
  let totalBadges = 0
  let activeStreaks = 0
  let checkedInLast7Days = 0

  for (const row of rows) {
    totalXp += row.xp
    totalBadges += legacyBadgeCount(row)
    if (row.streak > 0) activeStreaks++
    if (row.daysLast7 > 0) checkedInLast7Days++
  }

  const now = new Date()

  return {
    totalXpEarned: totalXp,
    badgesUnlocked: totalBadges,
    activeStreaks,
    checkedInLast7Days,
    leaderboardsEnabled: settings.leaderboardsEnabled,
    settings,
    awards,
    periods: { week: awardPeriodLabel('week', now), month: awardPeriodLabel('month', now) },
  }
}

/**
 * First page of the default board ("Last 7 days") so the preview paints with
 * data; `useLeaderboard` takes over and polls from there. `_gymId` is unused:
 * the RPC resolves the gym from the session.
 */
export async function getLeaderboard(_gymId: string): Promise<LeaderboardRow[]> {
  return getBoard('week', OWNER_BOARD_LIMIT)
}

// ─── Mutations ───────────────────────────────────────────────────────────────

/**
 * REMOVED: runMemberRowAction / runMemberBulkAction.
 *
 * These were a second, incomplete copy of the mutation logic in
 * `app/member-app/actions.ts`. Nothing imported them (the UI calls
 * `memberRowAction` / `memberBulkAction`), and their invitation branches were
 * actively wrong: they set `invitation_status = 'pending'` without creating an
 * auth identity, minting a token, or sending WhatsApp — producing members that
 * looked invited but had no usable invitation. Their `disable_portal` also only
 * flipped a flag, skipping the auth-user and activity-log cleanup the real
 * action performs.
 *
 * Deleted rather than fixed so there is exactly one implementation of these
 * mutations and no chance of the broken copy being wired up later.
 * Use `app/member-app/actions.ts`.
 */

// ─── Aggregate loader ────────────────────────────────────────────────────────

export async function getMemberAppData(
  gymId: string,
  _gymName?: string,
): Promise<MemberAppData> {
  const [portalRows, gamification, leaderboard] = await Promise.all([
    getMemberPortalRows(gymId),
    getGamificationSummary(gymId),
    getLeaderboard(gymId),
  ])

  return { portalRows, gamification, leaderboard }
}
