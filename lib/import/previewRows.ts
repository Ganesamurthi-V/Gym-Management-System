/**
 * lib/import/previewRows.ts
 * ─────────────────────────
 * The lists and counts behind the import preview table. Pure, and kept cheap: a list of thousands of rows
 * goes through here on every typed letter. Rows are identified by `_rowId`, which removing rows leaves alone.
 */
import type { ImportedRow } from '@/app/owner/import/page'
import { personKey, repeatedRows } from '@/lib/import/existing'
import { monthsForPlan, parseStartDate, resolveImportedMembership, type ImportedMembership } from '@/lib/import/membershipDates'

export const PREVIEW_PAGE_SIZE = 50

// An edit replaces the row object and leaves the others, so only the edited row is normalised again.
const keys = new WeakMap<ImportedRow, string | null>()
export function cachedPersonKey(row: ImportedRow): string | null {
  let key = keys.get(row)
  if (key === undefined) keys.set(row, key = personKey(row))
  return key
}

/** Everything repeatedRowIds reads: while this is unchanged, so is its answer. */
export function repeatSignature(rows: ImportedRow[]): string {
  return JSON.stringify(rows.map(r => [r._rowId, r._status === 'error' ? null : cachedPersonKey(r), r.start_date]))
}

export function repeatedRowIds(rows: ImportedRow[]): Set<number> {
  return new Set(Array.from(repeatedRows(rows, r => r._status !== 'error'), i => rows[i]._rowId!))
}

const missingId = (r: ImportedRow) => !r.member_number || !parseInt(r.member_number)

export function derivePreview(rows: ImportedRow[], existing: Set<string>, repeated: Set<number>, importCap: number | null) {
  const inGym = new Set<number>()
  const leftOut = new Set<number>()
  // Valid rows past the plan cap are hidden and never sent, so the preview shows exactly what will
  // be imported. Derived from row order, so deleting a row pulls the next one back in.
  const overCap = new Set<number>()
  const skippedRows: ImportedRow[] = []
  const importRows: ImportedRow[] = []
  let leftOutCount = 0
  let conflictCount = 0
  let seen = 0
  for (const r of rows) {
    const id = r._rowId!
    const known = r._status !== 'error' && existing.has(cachedPersonKey(r) ?? '')
    if (known) inGym.add(id)
    const out = (known || repeated.has(id)) && !r.add_anyway
    if (out) leftOut.add(id)
    if (known && !r.add_anyway) leftOutCount++
    if (r._status === 'error') skippedRows.push(r)
    else if (!out) {
      if (importCap !== null && seen >= importCap) overCap.add(id)
      else importRows.push(r)
      seen++
    }
    if (r._id_conflict && !out && !overCap.has(id)) conflictCount++
  }
  return {
    inGym, leftOut, overCap, skippedRows, importRows, leftOutCount, conflictCount,
    repeatedCount: leftOut.size - leftOutCount,
    noStartCount: importRows.filter(r => r._start_defaulted).length,
    missingIdCount: importRows.filter(missingId).length,
  }
}

/** The rows the table holds before any search, over all pages. */
export function tableRows(
  rows: ImportedRow[],
  originalById: Map<number | undefined, ImportedRow>,
  anyOriginallySkipped: boolean,
  inGym: Set<number>,
  repeated: Set<number>,
  overCap: Set<number>,
): ImportedRow[] {
  return rows.filter(r => {
    const id = r._rowId!
    if (overCap.has(id)) return false
    // A file with skipped rows shows only those, and whoever will not be added.
    return !anyOriginallySkipped || originalById.get(id)?._status === 'error' || inGym.has(id) || repeated.has(id)
  })
}

export function searchRows(rows: ImportedRow[], search: string): ImportedRow[] {
  if (!search) return rows
  const name = search.toLowerCase()
  return rows.filter(r => r.name.toLowerCase().includes(name) || r.phone.includes(search) || r.member_number.includes(search))
}

/** Page of the first row in the table whose Member ID stops the import, or null when none is in it. */
export function problemPage(table: ImportedRow[], leftOut: Set<number>, pageSize: number): number | null {
  const i = table.findIndex(r => !leftOut.has(r._rowId!) && (r._id_conflict || (r._status !== 'error' && missingId(r))))
  return i === -1 ? null : Math.floor(i / pageSize) + 1
}

/** A row's membership dates, or null for an unusable start date. The same inputs give the same object. */
export function cachedMembership(cache: Map<string, ImportedMembership | null>, row: ImportedRow, today: string): ImportedMembership | null {
  const months = monthsForPlan(row.plan, row.duration_months)
  const key = `${row.start_date}|${months}|${today}`
  let membership = cache.get(key)
  if (membership === undefined) {
    const parsed = parseStartDate(row.start_date, today)
    cache.set(key, membership = parsed.ok ? resolveImportedMembership({ startDate: parsed.date, durationMonths: months, today }) : null)
  }
  return membership
}

/**
 * Delayed copy of the rows to sessionStorage, because writing the whole list on every letter is slow.
 * A pending write is dropped when the stored list has changed since it was queued: saved rows were
 * taken out, or the wizard was cleared, and putting them back would import those members twice.
 */
export function createDraftWriter(key: string, delay: number) {
  let pending: { value: unknown; base: string | null } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => { clearTimeout(timer); pending = null }
  const flush = () => {
    const write = pending
    cancel()
    if (write && sessionStorage.getItem(key) === write.base) sessionStorage.setItem(key, JSON.stringify(write.value))
  }
  return {
    cancel,
    flush,
    schedule(value: unknown) {
      clearTimeout(timer)
      pending = { value, base: pending ? pending.base : sessionStorage.getItem(key) }
      timer = setTimeout(flush, delay)
    },
  }
}
