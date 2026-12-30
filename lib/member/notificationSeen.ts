/** Helpers for the bell's unread dot and the inbox. Both live in the member's browser only (no database). */
export const NOTIF_SEEN_KEY = 'gf-notif-seen'

/** Unread when there is a newest notification and it is newer than the last seen time (or nothing was seen yet). */
export function hasUnread(latestAt: string | null, seenAt: string | null): boolean {
  if (!latestAt) return false
  const latest = Date.parse(latestAt)
  if (Number.isNaN(latest)) return false
  if (!seenAt) return true
  const seen = Date.parse(seenAt)
  return Number.isNaN(seen) || latest > seen
}

export function readSeen(): string | null {
  try { return localStorage.getItem(NOTIF_SEEN_KEY) } catch { return null }
}

export function writeSeen(at: string): void {
  try { localStorage.setItem(NOTIF_SEEN_KEY, at) } catch { /* storage blocked: the dot just stays */ }
}

/** Notifications swiped away, remembered on this phone only. */
export const NOTIF_REMOVED_KEY = 'gf-notif-removed'
const REMOVED_CAP = 100

/** The stored list; anything unreadable counts as nothing removed. */
export function parseRemoved(raw: string | null): string[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** The list with `ids` added, newest last, keeping the last 100. */
export function addRemoved(removed: readonly string[], ids: readonly string[]): string[] {
  return [...new Set([...removed, ...ids])].slice(-REMOVED_CAP)
}

export function readRemoved(): string[] {
  try { return parseRemoved(localStorage.getItem(NOTIF_REMOVED_KEY)) } catch { return [] }
}

export function writeRemoved(ids: readonly string[]): void {
  try { localStorage.setItem(NOTIF_REMOVED_KEY, JSON.stringify(ids)) } catch { /* storage blocked: they come back next visit */ }
}
