import type { ImportedRow } from '@/app/owner/import/page'

export interface ReviewRow extends ImportedRow {
  _idx: number;
  _original_area: string;
  _area_override?: string;
  _save_alias?: boolean;
  _review_done?: boolean;
  suggestions?: Array<{ name: string; confidence: number; matched_by?: string }>;
  ai_reasoning?: string;
}

/**
 * The review page's rows. `rows` (import_rows) is the truth, so edits and deletes made on the preview
 * hold; `stored` (import_review_state) only adds the review progress of the same `_rowId`.
 */
export function mergeReviewRows(rows: ImportedRow[], stored: ReviewRow[] | null): ReviewRow[] {
  // Older sessions have rows without a _rowId; they must not match each other on undefined.
  const byId = new Map((stored ?? []).filter(r => r._rowId !== undefined).map(r => [r._rowId, r]))
  return rows.map((r, i) => {
    const old = r._rowId === undefined ? undefined : byId.get(r._rowId)
    if (!old) {
      return { ...r, _idx: i, _original_area: r.area, _save_alias: false, _review_done: (r._area_confidence ?? 0) >= 0.90 }
    }
    // Retyped on the preview: it leaves its old group, or accepting that group would overwrite it.
    const retyped = r.area !== old.area
    return {
      ...r,
      _idx: i,
      _original_area: retyped ? r.area : old._original_area,
      _save_alias: old._save_alias,
      _review_done: retyped ? true : old._review_done,
      suggestions: old.suggestions,
      ai_reasoning: old.ai_reasoning,
    }
  })
}
