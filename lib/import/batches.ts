/**
 * lib/import/batches.ts
 * ─────────────────────
 * A gym's list can be far longer than one request may carry, so the wizard works in groups.
 * No zod here: the preview page imports this, and schema.ts takes its row limit from it.
 */
import { personKey, type ImportPerson } from '@/lib/import/existing'

/** Rows one /api/import/confirm request accepts. */
export const IMPORT_BATCH_SIZE = 500

export interface BatchAnswer { imported: number; planSkipped: number; alreadyIn: number; repeated: number }

/** A group could not be saved; `saved` members from the groups before it were. */
export class ImportStopped extends Error {
  constructor(readonly saved: number, readonly reason: unknown) {
    super('import stopped')
  }
}

/**
 * Sends the rows group by group, in order. `onSaved` runs before the next send (not after the last one),
 * so the caller can forget those rows first; returning false stops there.
 */
export async function importInBatches<R extends ImportPerson & { add_anyway?: boolean }>(
  rows: R[],
  send: (group: R[]) => Promise<BatchAnswer>,
  onSaved: (group: R[], answer: BatchAnswer, imported: number) => boolean | void,
): Promise<BatchAnswer & { finished: boolean }> {
  const totals = { imported: 0, planSkipped: 0, alreadyIn: 0, repeated: 0, finished: true }
  const sent = new Set<string | null>()
  for (let from = 0; from < rows.length; from += IMPORT_BATCH_SIZE) {
    const group = rows.slice(from, from + IMPORT_BATCH_SIZE)
    let answer: BatchAnswer
    try {
      // Two rows for one person are both here only if the owner chose that. Once the first is saved the
      // server would take the second for an existing member, so say it is meant.
      answer = await send(sent.size === 0 ? group : group.map(r => {
        const key = personKey(r)
        return key && sent.has(key) ? { ...r, add_anyway: true } : r
      }))
    } catch (err) {
      throw new ImportStopped(totals.imported, err)
    }
    totals.imported += answer.imported
    totals.alreadyIn += answer.alreadyIn
    totals.repeated += answer.repeated
    const left = rows.length - from - group.length
    // The plan is full: nothing after this group would fit either.
    if (answer.planSkipped > 0) {
      totals.planSkipped = answer.planSkipped + left
      break
    }
    if (left === 0) break
    for (const r of group) { const key = personKey(r); if (key) sent.add(key) }
    if (onSaved(group, answer, totals.imported) === false) {
      totals.finished = false
      break
    }
  }
  return totals
}

/**
 * The server moves a taken member number to the next free one, seeing only its own group, so it could hand
 * out a number that a later group asks for. Move such rows above every number asked for before sending.
 */
export function keepNumbersFree<R extends { member_number: string }>(rows: R[], taken: Set<number>, nextId: number): R[] {
  let next = rows.reduce((max, r) => Math.max(max, parseInt(r.member_number) || 0), nextId - 1)
  const used = new Set<number>()
  return rows.map(r => {
    const n = parseInt(r.member_number)
    if (!n) return r
    if (!taken.has(n) && !used.has(n)) { used.add(n); return r }
    return { ...r, member_number: String(++next) }
  })
}

/** Takes saved rows out of every stored copy, so no step of the wizard can bring them back and send them again. */
export function forgetSavedRows(saved: { _rowId?: number }[]): void {
  const ids = new Set(saved.map(r => r._rowId))
  const keep = (r: { _rowId?: number }) => !ids.has(r._rowId)
  for (const key of ['import_rows', 'import_rows_original', 'import_review_state']) {
    const stored = sessionStorage.getItem(key)
    if (stored) sessionStorage.setItem(key, JSON.stringify(JSON.parse(stored).filter(keep)))
  }
  const temp = sessionStorage.getItem('import_temp_state')
  if (temp) {
    const state = JSON.parse(temp)
    sessionStorage.setItem('import_temp_state', JSON.stringify({ ...state, parsedRows: state.parsedRows.filter(keep) }))
  }
}

/** Numbers per question: they travel in the URL, which has an 8 KB limit. */
const NUMBERS_PER_REQUEST = 500
const PARALLEL_REQUESTS = 5

/** Which of these member numbers are taken, and the next free one. Null when any part could not be answered. */
export async function fetchMemberNumbers(numbers: number[]): Promise<{ next_id: number; conflicts: number[] } | null> {
  const groups: number[][] = []
  // At least one question, even with no numbers: the next free number is needed too.
  for (let i = 0; i === 0 || i < numbers.length; i += NUMBERS_PER_REQUEST) groups.push(numbers.slice(i, i + NUMBERS_PER_REQUEST))

  const answers: { next_id: number; conflicts: number[] }[] = []
  for (let i = 0; i < groups.length; i += PARALLEL_REQUESTS) {
    const part = await Promise.all(groups.slice(i, i + PARALLEL_REQUESTS).map(async group => {
      const res = await fetch(`/api/import/next-member-id?${new URLSearchParams({
        ...(group.length > 0 && { requested: group.join(',') }),
      })}`)
      return res.ok ? await res.json() as { next_id: number; conflicts: number[] } : null
    }))
    for (const answer of part) {
      if (!answer) return null
      answers.push(answer)
    }
  }
  return { next_id: answers[0].next_id, conflicts: answers.flatMap(a => a.conflicts ?? []) }
}
