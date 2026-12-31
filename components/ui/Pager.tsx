'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'

const button = 'w-11 h-11 md:w-8 md:h-8 flex items-center justify-center rounded-lg border border-surface-border text-slate-500 hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-transparent transition-colors'

/** The page really shown: a search or a delete can leave the chosen one past the end. Pages start at 1. */
export function clampPage(page: number, total: number, pageSize: number): number {
  return Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / pageSize)))
}

/** "Showing 1–50 of 2,000" with previous / next. Renders nothing when everything fits on one page. */
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  if (total <= pageSize) return null
  const pages = Math.ceil(total / pageSize)
  return (
    <div className="flex items-center justify-between">
      <p className="text-xs text-slate-500">
        Showing {((page - 1) * pageSize + 1).toLocaleString('en-IN')}–{Math.min(page * pageSize, total).toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}
      </p>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page" className={button}>
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="text-xs font-semibold text-slate-600 px-2">{page} / {pages}</span>
        <button type="button" onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Next page" className={button}>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}
