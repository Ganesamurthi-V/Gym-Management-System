import { describe, expect, it } from 'vitest'
import type { ImportedRow } from '@/app/owner/import/page'
import { mergeReviewRows, type ReviewRow } from '@/lib/import/reviewRows'

const row = (id: number | undefined, extra: Partial<ImportedRow> = {}): ImportedRow => ({
  _rowId: id, name: `Name ${id}`, phone: '9999999999', plan: 'monthly', start_date: '2026-01-01',
  amount: '500', payment_mode: 'cash', gender: '', age: '', area: 'Anna Nagar', member_number: String(id), ...extra,
})
const reviewed = (id: number | undefined, extra: Partial<ReviewRow> = {}): ReviewRow => ({
  ...row(id), _idx: id ?? 0, _original_area: 'anna ngr', _save_alias: true, _review_done: true,
  suggestions: [{ name: 'Anna Nagar', confidence: 0.8 }], ai_reasoning: 'why', ...extra,
})

describe('mergeReviewRows', () => {
  it('keeps what was corrected on the preview', () => {
    const [r] = mergeReviewRows([row(0, { name: 'Fixed', phone: '8888888888', start_date: '2026-02-02' })], [reviewed(0)])
    expect(r).toMatchObject({ name: 'Fixed', phone: '8888888888', start_date: '2026-02-02' })
  })

  it('keeps a deleted row deleted, with the order and positions of the new list', () => {
    const out = mergeReviewRows([row(0), row(2)], [reviewed(0), reviewed(1), reviewed(2, { _original_area: 'two' })])
    expect(out.map(r => [r._rowId, r._idx])).toEqual([[0, 0], [2, 1]])
    expect(out[1]._original_area).toBe('two')
  })

  it('keeps review progress', () => {
    const [r] = mergeReviewRows([row(0)], [reviewed(0)])
    expect(r).toMatchObject({
      _original_area: 'anna ngr', _save_alias: true, _review_done: true, ai_reasoning: 'why',
      suggestions: [{ name: 'Anna Nagar', confidence: 0.8 }],
    })
  })

  it('does not let a retyped area be overwritten by its old group', () => {
    const [r] = mergeReviewRows([row(0, { area: 'T Nagar' })], [reviewed(0, { _review_done: false })])
    expect(r).toMatchObject({ area: 'T Nagar', _original_area: 'T Nagar', _review_done: true })
  })

  it('gives rows without a stored match fresh defaults', () => {
    const out = mergeReviewRows([row(0, { _area_confidence: 0.95 }), row(1, { _area_confidence: 0.5 })], null)
    expect(out[0]).toMatchObject({ _idx: 0, _original_area: 'Anna Nagar', _save_alias: false, _review_done: true })
    expect(out[1]).toMatchObject({ _idx: 1, _review_done: false })
  })

  it('never matches rows that have no _rowId', () => {
    const [r] = mergeReviewRows([row(undefined)], [reviewed(undefined)])
    expect(r).toMatchObject({ _original_area: 'Anna Nagar', _save_alias: false, _review_done: false })
  })
})
