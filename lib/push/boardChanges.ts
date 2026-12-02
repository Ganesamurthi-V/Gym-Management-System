/**
 * Pure rules for the leaderboard push events. No I/O.
 *
 * Mirror of the weekly board in get_gym_leaderboard('week') (supabase-schema.sql): only members who show on the
 * board and have at least one attended day in the rolling last 7 days are ranked; order is days DESC then name
 * ASC, and RANK() gives the same rank only to rows equal on both (in practice: position). Change both together.
 */
import { MIN_BOARD_SIZE_FOR_RANK_UP } from '@/lib/whatsapp/gamificationNudges'

export interface BoardEntry {
  id: string
  /** Full name; only used to order ties exactly as the SQL does. Never put it in a message. */
  name: string
  /** Attended days in the rolling last 7 days. */
  days: number
  /** members.show_on_leaderboard */
  visible: boolean
}

export interface RankedEntry extends BoardEntry { rank: number }

export interface BoardChanges {
  /** Members the checker just passed, with the rank each now holds. */
  passed: Array<{ memberId: string; rank: number }>
  /** The checker's new rank when it is 1, 2 or 3 and better than before; otherwise null. */
  checkerTopRank: number | null
}

const NONE: BoardChanges = { passed: [], checkerTopRank: null }

/** The weekly board as members see it, best first. */
export function rankWeeklyBoard(entries: readonly BoardEntry[]): RankedEntry[] {
  const sorted = entries
    .filter(e => e.visible && e.days > 0)
    .map(e => ({ ...e, name: e.name.trim() }))
    .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  const out: RankedEntry[] = []
  sorted.forEach((e, i) => {
    const prev = out[i - 1]
    // SQL RANK(): a tie needs the same days AND the same name.
    out.push({ ...e, rank: prev && prev.days === e.days && prev.name === e.name ? prev.rank : i + 1 })
  })
  return out
}

/**
 * What one check-in changed on the board. `before` and `after` are the gym's entries without and with the new
 * attendance row. A second session on the same day adds no attended day, so both boards match and nothing is returned.
 * Returns nothing when the checker is not on the board (opted out, no days) or the board is too small to matter.
 */
export function boardChanges(before: readonly BoardEntry[], after: readonly BoardEntry[], checkerId: string): BoardChanges {
  const afterBoard = rankWeeklyBoard(after)
  const me = afterBoard.find(e => e.id === checkerId)
  if (!me || afterBoard.length < MIN_BOARD_SIZE_FOR_RANK_UP) return NONE

  const beforeRanks = new Map(rankWeeklyBoard(before).map(e => [e.id, e.rank]))
  // Not on the board before = behind everyone.
  const myBefore = beforeRanks.get(checkerId) ?? Infinity

  const passed: BoardChanges['passed'] = []
  for (const other of afterBoard) {
    if (other.id === checkerId) continue
    const otherBefore = beforeRanks.get(other.id)
    // Level or ahead before, strictly behind now.
    if (otherBefore !== undefined && otherBefore <= myBefore && other.rank > me.rank) passed.push({ memberId: other.id, rank: other.rank })
  }
  return { passed, checkerTopRank: me.rank <= 3 && me.rank < myBefore ? me.rank : null }
}
