'use client'

/**
 * features/member-app/hooks/useMemberAppFilters.ts
 *
 * Client-side filtering and row selection for the module's member table.
 */

import { useCallback, useMemo, useState } from 'react'

/**
 * Applies search + status filtering to a row list.
 *
 * An empty `statuses` array means "all statuses", matching the chip-row UX
 * where nothing selected is the unfiltered default.
 */
export function useFilteredRows<TRow, TStatus extends string>(
  rows: TRow[],
  filters: { search: string; statuses: TStatus[] },
  accessors: {
    searchText: (row: TRow) => string
    status?: (row: TRow) => TStatus
  },
): TRow[] {
  const { search, statuses } = filters
  const { searchText, status } = accessors

  return useMemo(() => {
    const query = search.trim().toLowerCase()
    return rows.filter(row => {
      if (query && !searchText(row).toLowerCase().includes(query)) return false
      if (statuses.length > 0 && status && !statuses.includes(status(row))) return false

      return true
    })
  }, [rows, search, statuses, searchText, status])
}

/** Checkbox selection state for bulk actions. */
export function useRowSelection<TId extends string>(allIds: TId[]) {
  const [selected, setSelected] = useState<TId[]>([])

  const toggle = useCallback((id: TId) => {
    setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }, [])

  const clear = useCallback(() => setSelected([]), [])

  // Gives back a selection whose bulk action failed, unless a new one has been started.
  const restore = useCallback((ids: TId[]) => {
    setSelected(prev => (prev.length ? prev : ids))
  }, [])

  // Only ids still present in the current view stay selected, so a filter change
  // cannot silently submit a bulk action against hidden rows.
  const visibleSelected = useMemo(
    () => selected.filter(id => allIds.includes(id)),
    [selected, allIds],
  )

  const allVisibleSelected = allIds.length > 0 && visibleSelected.length === allIds.length

  const toggleAll = useCallback(() => {
    setSelected(prev => (allIds.every(id => prev.includes(id)) ? [] : allIds))
  }, [allIds])

  return {
    selected: visibleSelected,
    isSelected: (id: TId) => visibleSelected.includes(id),
    toggle,
    toggleAll,
    allVisibleSelected,
    clear,
    restore,
    count: visibleSelected.length,
  }
}
