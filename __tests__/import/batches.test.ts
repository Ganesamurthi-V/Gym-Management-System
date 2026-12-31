/** Big imports go up in groups the confirm route accepts (lib/import/batches.ts). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  IMPORT_BATCH_SIZE, ImportStopped, fetchMemberNumbers, forgetSavedRows, importInBatches, keepNumbersFree,
  type BatchAnswer,
} from '@/lib/import/batches'
import { MAX_IMPORT_ROWS } from '@/lib/import/schema'

type Row = { _rowId: number; name: string; phone: string; member_number: string; add_anyway?: boolean }
const rowsOf = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ _rowId: i, name: `Member ${i}`, phone: String(9000000000 + i), member_number: String(i + 1) }))
const saved = (n: number, extra: Partial<BatchAnswer> = {}): BatchAnswer =>
  ({ imported: n, planSkipped: 0, alreadyIn: 0, repeated: 0, ...extra })

afterEach(() => { vi.unstubAllGlobals() })

describe('importInBatches', () => {
  it('uses the group size the server accepts', () => {
    expect(IMPORT_BATCH_SIZE).toBe(MAX_IMPORT_ROWS)
  })

  it('sends 1,200 rows as 500, 500, 200 in order, dropping each saved group before the next send', async () => {
    const log: string[] = []
    const totals = await importInBatches(rowsOf(1200),
      async group => { log.push(`send ${group.length} from ${group[0]._rowId}`); return saved(group.length, { alreadyIn: 1, repeated: 2 }) },
      (group, _answer, total) => { log.push(`drop ${group.length}, ${total} so far`) })
    expect(log).toEqual(['send 500 from 0', 'drop 500, 500 so far', 'send 500 from 500', 'drop 500, 1000 so far', 'send 200 from 1000'])
    expect(totals).toEqual({ imported: 1200, planSkipped: 0, alreadyIn: 3, repeated: 6, finished: true })
  })

  it('stops at a failed group and says how many were saved before it', async () => {
    const reason = new Error('nope')
    const send = vi.fn()
      .mockResolvedValueOnce(saved(500))
      .mockRejectedValueOnce(reason)
    const dropped = vi.fn()
    const err = await importInBatches(rowsOf(1200), send, dropped).catch(e => e)
    expect(err).toBeInstanceOf(ImportStopped)
    expect(err).toMatchObject({ saved: 500, reason })
    expect(send).toHaveBeenCalledTimes(2)
    expect(dropped).toHaveBeenCalledTimes(1)
  })

  it('stops when the plan limit skips rows, and counts everything left as skipped', async () => {
    const send = vi.fn().mockResolvedValue(saved(30, { planSkipped: 470 }))
    const totals = await importInBatches(rowsOf(1200), send, vi.fn())
    expect(send).toHaveBeenCalledTimes(1)
    expect(totals).toMatchObject({ imported: 30, planSkipped: 1170, finished: true })
  })

  it('one group is one send of the rows as they are, with nothing dropped', async () => {
    const rows = rowsOf(3)
    const send = vi.fn().mockResolvedValue(saved(3))
    const dropped = vi.fn()
    await importInBatches(rows, send, dropped)
    expect(send.mock.calls).toEqual([[rows]])
    expect(dropped).not.toHaveBeenCalled()
  })

  it('stops quietly when the page was left, unless nothing remained', async () => {
    const send = vi.fn().mockResolvedValue(saved(500))
    expect(await importInBatches(rowsOf(1200), send, () => false)).toMatchObject({ finished: false, imported: 500 })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('still adds a second person of the same name and phone when the first went in an earlier group', async () => {
    const rows = rowsOf(501)
    rows[500] = { ...rows[0], _rowId: 500 }
    rows[0] = { ...rows[0], add_anyway: true }
    const sent: Row[][] = []
    await importInBatches(rows, async group => { sent.push(group); return saved(group.length) }, () => {})
    // In one request the server keeps both; across two it would take the second for an existing member.
    expect(sent[1]).toEqual([{ ...rows[500], add_anyway: true }])
  })
})

describe('keepNumbersFree', () => {
  it('moves taken and repeated numbers above every number asked for, so no later row loses its own', () => {
    const rows = [1, 2, 3, 3].map((n, i) => ({ _rowId: i, member_number: String(n) }))
    expect(keepNumbersFree(rows, new Set([1]), 2).map(r => r.member_number)).toEqual(['4', '2', '3', '5'])
    expect(keepNumbersFree(rows.slice(1, 3), new Set(), 900)).toEqual(rows.slice(1, 3))
  })
})

describe('forgetSavedRows', () => {
  it('removes the saved rows from every stored copy and leaves the rest', () => {
    const all = rowsOf(3)
    const store = new Map<string, string>([
      ['import_rows', JSON.stringify(all)],
      ['import_rows_original', JSON.stringify(all)],
      ['import_review_state', JSON.stringify(all)],
      ['import_temp_state', JSON.stringify({ parsedRows: all, fileName: 'a.csv' })],
    ])
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
    })
    forgetSavedRows(all.slice(0, 2))
    for (const k of ['import_rows', 'import_rows_original', 'import_review_state']) {
      expect(JSON.parse(store.get(k)!), k).toEqual([all[2]])
    }
    expect(JSON.parse(store.get('import_temp_state')!)).toEqual({ parsedRows: [all[2]], fileName: 'a.csv' })
  })
})

describe('fetchMemberNumbers', () => {
  const stubFetch = (fail = -1) => {
    let active = 0, most = 0, call = 0
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      const mine = call++
      urls.push(url)
      most = Math.max(most, ++active)
      await Promise.resolve()
      active--
      const asked = new URL(url, 'http://x').searchParams.get('requested')?.split(',').map(Number) ?? []
      return { ok: mine !== fail, json: async () => ({ next_id: 7, conflicts: asked.slice(0, 1) }) }
    })
    return { urls, most: () => most }
  }
  const numbers = Array.from({ length: 3200 }, (_, i) => 1_000_000 + i)

  it('asks in groups of 500, at most 5 at once, and joins the conflicts', async () => {
    const f = stubFetch()
    const answer = await fetchMemberNumbers(numbers)
    expect(f.urls).toHaveLength(7)
    expect(f.most()).toBe(5)
    expect(Math.max(...f.urls.map(u => u.length))).toBeLessThan(6000)
    expect(answer).toEqual({ next_id: 7, conflicts: [0, 500, 1000, 1500, 2000, 2500, 3000].map(i => 1_000_000 + i) })
  })

  it('still asks for the next number when no numbers are given', async () => {
    const f = stubFetch()
    expect(await fetchMemberNumbers([])).toEqual({ next_id: 7, conflicts: [] })
    expect(f.urls).toEqual(['/api/import/next-member-id?'])
  })

  it('answers null when any group fails', async () => {
    stubFetch(1)
    expect(await fetchMemberNumbers(numbers)).toBeNull()
  })
})
