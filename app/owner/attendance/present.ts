// Pure rules for the kiosk: today's present count and the queue of entries. Unit tested.

/** `ids` are recent attendance rows already counted in `total`, so a check-in is never counted twice. */
export type Present = { total: number; ids: string[] }

export function addPresent(p: Present, id: string): Present {
  return p.ids.includes(id) ? p : { total: p.total + 1, ids: [id, ...p.ids] }
}

export function removePresent(p: Present, id: string): Present {
  return p.ids.includes(id) ? { total: Math.max(0, p.total - 1), ids: p.ids.filter(x => x !== id) } : p
}

/** One submitted number. `card` is null until the server has answered. Shown in submit order. */
export type Entry<C> = { id: number; key: string; label: string; card: C | null }

/**
 * A number still being checked, or waiting behind another card, has not been told its result yet.
 * Sending it again would toggle it straight back out, so the repeat is ignored.
 */
export function isRepeat<C>(entries: Entry<C>[], key: string, failed: (card: C) => boolean = () => false): boolean {
  // A queued failure saved nothing, so entering that number again is a real retry, not a repeat.
  return entries.some((e, i) => e.key === key && (e.card === null || (i > 0 && !failed(e.card))))
}

export function resolveEntry<C>(entries: Entry<C>[], id: number, card: C): Entry<C>[] {
  return entries.map(e => (e.id === id ? { ...e, card } : e))
}
