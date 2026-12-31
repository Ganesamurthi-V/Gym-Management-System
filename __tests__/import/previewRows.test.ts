import { describe, it, expect, afterEach, vi } from 'vitest'
import type { ImportedRow } from '@/app/owner/import/page'
import { forgetSavedRows } from '@/lib/import/batches'
import { clearImportStorage } from '@/lib/import/storage'
import { personKey, repeatedRows } from '@/lib/import/existing'
import { monthsForPlan, parseStartDate, resolveImportedMembership } from '@/lib/import/membershipDates'
import {
  cachedMembership, createDraftWriter, derivePreview, problemPage, repeatedRowIds, searchRows, tableRows,
} from '@/lib/import/previewRows'

const TODAY = '2026-12-31'

/** 200 rows with skipped, repeated, already-in-gym, add-anyway, conflicting and ID-less ones mixed in. */
function sample(): ImportedRow[] {
  return Array.from({ length: 200 }, (_, i) => ({
    _rowId: i + 1000,
    name: i % 17 === 0 ? 'Ravi Kumar' : i === 50 || i === 150 ? 'Sita Devi' : `Member ${i}`,
    phone: i % 17 === 0 ? '9876543210' : i === 50 || i === 150 ? '9876500000' : i % 31 === 0 ? '' : String(9000000000 + i),
    plan: ['monthly', 'quarterly', 'annual'][i % 3],
    start_date: i % 23 === 0 ? '' : `2026-${String((i % 12) + 1).padStart(2, '0')}-10`,
    duration_months: i % 19 === 0 ? 1.5 : undefined,
    amount: '500', payment_mode: 'cash', gender: '', age: '', area: '',
    member_number: i % 41 === 0 ? '' : String(i + 1),
    _status: i % 13 === 5 ? 'error' as const : undefined,
    _start_defaulted: i % 11 === 0,
    add_anyway: i % 34 === 0 ? true : undefined,
    _id_conflict: i === 3 || i === 120 || i === 34,
  }))
}

/** The logic as it was written inline in the preview page, by row index. */
function reference(rows: ImportedRow[], originalRows: ImportedRow[], existing: Set<string>, importCap: number | null, search: string) {
  const isExisting = (r: ImportedRow) => r._status !== 'error' && existing.has(personKey(r) ?? '')
  const repeatedIdx = repeatedRows(rows, r => r._status !== 'error')
  const isLeftOut = (r: ImportedRow, i: number) => (isExisting(r) || repeatedIdx.has(i)) && !r.add_anyway
  const leftOutCount = rows.filter(r => isExisting(r) && !r.add_anyway).length
  const repeatedCount = rows.filter(isLeftOut).length - leftOutCount
  const skippedRows = rows.filter(r => r._status === 'error')
  const overCapIdx = new Set<number>()
  if (importCap !== null) {
    let seen = 0
    rows.forEach((r, i) => {
      if (r._status === 'error' || isLeftOut(r, i)) return
      if (seen >= importCap) overCapIdx.add(i)
      seen++
    })
  }
  const importRows = rows.filter((r, i) => !overCapIdx.has(i) && !isLeftOut(r, i) && r._status !== 'error')
  const anyOriginallySkipped = originalRows.some(o => o._status === 'error')
  const filtered = rows.map((r, i) => ({ r, i })).filter(({ r, i }) => {
    if (overCapIdx.has(i)) return false
    if (anyOriginallySkipped) {
      const orig = originalRows.find(o => o._rowId === r._rowId)
      if (!(orig && orig._status === 'error') && !isExisting(r) && !repeatedIdx.has(i)) return false
    }
    return r.name.toLowerCase().includes(search.toLowerCase()) || r.phone.includes(search) || r.member_number.includes(search)
  }).map(x => x.r)
  return {
    leftOutCount, repeatedCount, skippedRows, importRows, filtered,
    overCap: overCapIdx.size,
    noStartCount: importRows.filter(r => r._start_defaulted).length,
    conflictCount: rows.filter((r, i) => r._id_conflict && !overCapIdx.has(i) && !isLeftOut(r, i)).length,
    missingIdCount: importRows.filter(r => !r.member_number || !parseInt(r.member_number)).length,
  }
}

function current(rows: ImportedRow[], originalRows: ImportedRow[], existing: Set<string>, importCap: number | null, search: string) {
  const repeated = repeatedRowIds(rows)
  const d = derivePreview(rows, existing, repeated, importCap)
  const byId = new Map(originalRows.map(r => [r._rowId, r]))
  const table = tableRows(rows, byId, originalRows.some(o => o._status === 'error'), d.inGym, repeated, d.overCap)
  return {
    leftOutCount: d.leftOutCount, repeatedCount: d.repeatedCount, skippedRows: d.skippedRows, importRows: d.importRows,
    filtered: searchRows(table, search), overCap: d.overCap.size, noStartCount: d.noStartCount,
    conflictCount: d.conflictCount, missingIdCount: d.missingIdCount,
  }
}

describe('preview lists match the old inline logic', () => {
  const rows = sample()
  const existing = new Set(rows.filter((_, i) => i % 9 === 4).map(r => personKey(r)!).filter(Boolean))
  const originals = {
    'with skipped rows (skipped-only view)': rows.map(r => ({ ...r })),
    'with no skipped rows': rows.map(r => ({ ...r, _status: undefined })),
  }
  for (const [label, original] of Object.entries(originals)) {
    for (const cap of [null, 0, 25, 500]) {
      for (const search of ['', 'member 1', 'RAVI', '90000001', '12', 'nothing']) {
        it(`${label}, cap ${cap}, search "${search}"`, () => {
          expect(current(rows, original, existing, cap, search)).toEqual(reference(rows, original, existing, cap, search))
        })
      }
    }
  }
  it('the sample really exercises the cases', () => {
    const r = reference(rows, rows, existing, 25, '')
    for (const [name, n] of Object.entries({ ...r, skippedRows: r.skippedRows.length, importRows: r.importRows.length, filtered: r.filtered.length })) {
      expect(n, name).toBeGreaterThan(0)
    }
  })
})

describe('problemPage', () => {
  const rows = sample().map(r => ({ ...r, _status: undefined, _id_conflict: false, member_number: '7', name: `P${r._rowId}`, phone: '' }))
  const none = new Set<number>()

  it('is the page of the first row with a taken or missing ID', () => {
    expect(problemPage(rows, none, 50)).toBeNull()
    expect(problemPage(rows.map((r, i) => i === 120 ? { ...r, _id_conflict: true } : r), none, 50)).toBe(3)
    expect(problemPage(rows.map((r, i) => i === 50 || i === 120 ? { ...r, member_number: '' } : r), none, 50)).toBe(2)
  })

  it('ignores left-out rows, and a missing ID on a row that will be skipped', () => {
    const bad = rows.map((r, i) => i === 0 ? { ...r, _id_conflict: true } : i === 60 ? { ...r, member_number: '', _status: 'error' as const } : r)
    expect(problemPage(bad, new Set([1000]), 50)).toBeNull()
  })
})

describe('cachedMembership', () => {
  it('equals the uncached maths, and returns the same object for the same inputs', () => {
    const cache = new Map()
    for (const row of [...sample(), ...sample()]) {
      const parsed = parseStartDate(row.start_date, TODAY)
      const plain = parsed.ok
        ? resolveImportedMembership({ startDate: parsed.date, durationMonths: monthsForPlan(row.plan, row.duration_months), today: TODAY })
        : null
      expect(cachedMembership(cache, row, TODAY)).toEqual(plain)
      expect(cachedMembership(cache, row, TODAY)).toBe(cachedMembership(cache, { ...row }, TODAY))
    }
    expect(cachedMembership(cache, sample()[1], '2027-06-01')!.daysLeft).not.toBe(cachedMembership(cache, sample()[1], TODAY)!.daysLeft)
  })
})

describe('createDraftWriter', () => {
  const list = (...ids: number[]) => ids.map(_rowId => ({ _rowId }))
  const stored = () => JSON.parse(sessionStorage.getItem('import_rows')!)

  function setup() {
    vi.useFakeTimers()
    const store = new Map<string, string>()
    vi.stubGlobal('window', {})
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
      removeItem: (k: string) => { store.delete(k) },
    })
    sessionStorage.setItem('import_rows', JSON.stringify(list(1, 2, 3)))
    return createDraftWriter('import_rows', 300)
  }
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('writes once, 300 ms after the last change', () => {
    const draft = setup()
    draft.schedule(list(1, 2))
    vi.advanceTimersByTime(200)
    draft.schedule(list(1))
    vi.advanceTimersByTime(299)
    expect(stored()).toEqual(list(1, 2, 3))
    vi.advanceTimersByTime(1)
    expect(stored()).toEqual(list(1))
  })

  it('flush writes now, and nothing later', () => {
    const draft = setup()
    draft.schedule(list(1, 2))
    draft.flush()
    expect(stored()).toEqual(list(1, 2))
    sessionStorage.removeItem('import_rows')
    vi.runAllTimers()
    draft.flush()
    expect(sessionStorage.getItem('import_rows')).toBeNull()
  })

  it('cancel drops the write', () => {
    const draft = setup()
    draft.schedule(list(9))
    draft.cancel()
    vi.runAllTimers()
    expect(stored()).toEqual(list(1, 2, 3))
  })

  it('never puts back rows that were saved and forgotten, even after a later change', () => {
    const draft = setup()
    draft.schedule(list(1, 2, 3))
    forgetSavedRows(list(1))
    draft.schedule(list(1, 2, 3))
    vi.runAllTimers()
    draft.flush()
    expect(stored()).toEqual(list(2, 3))
  })

  it('never recreates cleared storage', () => {
    const draft = setup()
    draft.schedule(list(1, 2, 3))
    clearImportStorage()
    draft.flush()
    vi.runAllTimers()
    expect(sessionStorage.getItem('import_rows')).toBeNull()
  })
})
