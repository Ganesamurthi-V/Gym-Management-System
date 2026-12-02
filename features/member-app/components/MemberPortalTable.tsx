'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  MoreVertical, Loader2, ChevronLeft, ChevronRight, Users,
  Send, RefreshCw, Ban, CheckCircle2, KeyRound, LogOut,
} from 'lucide-react'
import type { MemberBulkAction, MemberPortalRow, MemberRowAction } from '@/types/member-app'
import { memberRowAction, memberBulkAction } from '@/app/owner/member-app/actions'
import { cn } from '@/lib/utils'
import { useAsyncAction } from '../hooks/useMemberAppActions'
import { useFilteredRows, useRowSelection, useTableFilters } from '../hooks/useMemberAppFilters'
import {
  APP_USE_LABEL, APP_USE_TONE, appUseStatus, duplicatePhones, lastOpenedText,
} from '../utils/appStatus'
import type { AppUseStatus } from '../utils/appStatus'
import { Badge, Card, EmptyState, SearchInput, TableWrap, Td, Th, Tr } from './ui'

const PAGE_SIZE = 8

type FilterId = 'all' | AppUseStatus

const FILTER_ORDER: readonly AppUseStatus[] = ['using', 'invited', 'not_invited', 'blocked']

type RowHandler = (row: MemberPortalRow, action: MemberRowAction) => Promise<void>

/** The one action an owner most likely wants for this status; `using` needs none. */
function primaryAction(row: MemberPortalRow): { label: string; action: MemberRowAction; icon: React.ReactNode } | null {
  switch (appUseStatus(row)) {
    case 'not_invited': return { label: 'Invite', action: 'send_invitation', icon: <Send className="w-3.5 h-3.5" /> }
    case 'invited':     return { label: 'Remind', action: 'resend_invitation', icon: <RefreshCw className="w-3.5 h-3.5" /> }
    case 'blocked':
      return {
        label: 'Unblock',
        action: row.suspended ? 'reactivate_access' : 'enable_portal',
        icon: <CheckCircle2 className="w-3.5 h-3.5" />,
      }
    default: return null
  }
}

export default function MemberPortalTable({ rows: initialRows, onMutationComplete }: { rows: MemberPortalRow[]; onMutationComplete?: (rows?: MemberPortalRow[]) => void }) {
  const [rows, setRows] = useState(initialRows)
  const [page, setPage] = useState(1)
  const [filter, setFilter] = useState<FilterId>('all')
  const filters = useTableFilters<AppUseStatus>()
  const { run, isPending, isBusy } = useAsyncAction()

  useEffect(() => setRows(initialRows), [initialRows])

  const statuses = useMemo<AppUseStatus[]>(() => (filter === 'all' ? [] : [filter]), [filter])
  const filtered = useFilteredRows(rows, { search: filters.search, statuses, from: '', to: '' }, {
    searchText: row => `${row.memberName} ${row.memberNumber} ${row.phone}`,
    status: appUseStatus,
  })

  const counts = useMemo(() => {
    const c: Record<AppUseStatus, number> = { using: 0, invited: 0, not_invited: 0, blocked: 0 }
    for (const row of rows) c[appUseStatus(row)]++
    return c
  }, [rows])

  const dupes = useMemo(() => duplicatePhones(rows), [rows])
  const now = new Date()

  // Clamp the page when filtering shrinks the result set below the current page.
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  useEffect(() => { if (page !== safePage) setPage(safePage) }, [page, safePage])

  const pageRows = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  )

  const pageIds = useMemo(() => pageRows.map(r => r.memberId), [pageRows])
  const selection = useRowSelection(pageIds)

  /** Optimistically reflect the mutation locally; the service is a stub. */
  function applyLocal(memberId: string, action: MemberRowAction) {
    setRows(prev => prev.map(row => {
      if (row.memberId !== memberId) return row
      switch (action) {
        case 'enable_portal':  return { ...row, portalStatus: 'enabled' }
        case 'disable_portal': return { ...row, portalStatus: 'disabled' }
        case 'send_invitation':
        case 'resend_invitation': return { ...row, invitationStatus: 'pending' }
        case 'suspend_access':    return { ...row, suspended: true, portalStatus: 'disabled' }
        case 'reactivate_access': return { ...row, suspended: false, portalStatus: 'enabled' }
        default: return row
      }
    }))
  }

  async function handleRowAction(row: MemberPortalRow, action: MemberRowAction) {
    const result = await run(`${row.memberId}:${action}`, () => memberRowAction(action, row.memberId))
    if (result?.success || result?.invitationCreated) {
      applyLocal(row.memberId, action)
      // Notify parent to update overview cards and trigger server refresh
      onMutationComplete?.(rows.map(r => {
        if (r.memberId !== row.memberId) return r
        switch (action) {
          case 'enable_portal':  return { ...r, portalStatus: 'enabled' as const, suspended: false }
          case 'disable_portal': return { ...r, portalStatus: 'disabled' as const }
          case 'send_invitation':
          case 'resend_invitation': return { ...r, invitationStatus: 'pending' as const, portalStatus: 'enabled' as const }
          case 'suspend_access':    return { ...r, suspended: true, portalStatus: 'disabled' as const }
          case 'reactivate_access': return { ...r, suspended: false, portalStatus: 'enabled' as const }
          default: return r
        }
      }))
    }
  }

  async function handleBulk(action: MemberBulkAction) {
    const ids = [...selection.selected]
    const result = await run(action, () => memberBulkAction(action, ids))
    if (!result?.success && !(action === 'bulk_send_invitation' && result?.invitationCreated)) return

    if (action === 'bulk_send_invitation') {
      // Per-member outcomes can differ. Do not mark every selected row pending
      // from an aggregate result; refresh from the authoritative server rows.
      selection.clear()
      onMutationComplete?.()
      return
    }

    if (action === 'bulk_enable_portal') ids.forEach(id => applyLocal(id, 'enable_portal'))
    if (action === 'bulk_suspend') ids.forEach(id => applyLocal(id, 'suspend_access'))
    selection.clear()
    onMutationComplete?.()
  }

  const chips: Array<{ id: FilterId; label: string; count: number }> = [
    { id: 'all', label: 'All', count: rows.length },
    ...FILTER_ORDER
      .filter(id => id !== 'blocked' || counts.blocked > 0)
      .map(id => ({ id, label: APP_USE_LABEL[id], count: counts[id] })),
  ]

  const checkboxClass = 'w-4 h-4 rounded border-surface-border text-brand-600 focus:ring-brand-500/30'

  return (
    <Card className="!p-4 sm:!p-6">
      <div className="mb-4">
        <SearchInput
          value={filters.search}
          onChange={value => { filters.setSearch(value); setPage(1) }}
          placeholder="Search name, ID or phone"
        />
      </div>

      <div className="flex flex-wrap gap-1.5 mb-4">
        {chips.map(chip => {
          const active = filter === chip.id
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => { setFilter(chip.id); setPage(1) }}
              aria-pressed={active}
              className={cn(
                'min-h-[44px] md:min-h-[32px] rounded-full px-3 text-xs font-semibold border transition-colors',
                active
                  ? 'bg-brand-50 text-brand-700 border-brand-200'
                  : 'bg-surface text-slate-500 border-surface-border hover:bg-surface-secondary',
              )}
            >
              {chip.label} ({chip.count})
            </button>
          )
        })}
      </div>

      {selection.count > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-4 p-3 bg-brand-50 border border-brand-100 rounded-xl">
          <span className="text-sm font-semibold text-brand-700 mr-1">
            {selection.count} selected
          </span>
          <BulkButton label="Send invitation" action="bulk_send_invitation" onRun={handleBulk} isPending={isPending} isBusy={isBusy} />
          <BulkButton label="Block" action="bulk_suspend" onRun={handleBulk} isPending={isPending} isBusy={isBusy} />
          <button
            type="button"
            onClick={selection.clear}
            className="min-h-[44px] md:min-h-0 text-xs font-semibold text-slate-500 hover:text-slate-700 ml-auto"
          >
            Clear
          </button>
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="No members match your filters"
          message="Adjust the search text or status filters to see more members."
        />
      ) : (
        <>
          {/* Phone: one card per member; a 5-column table does not fit 360px. */}
          <div className="md:hidden">
            <label className="flex items-center gap-3 min-h-[44px] text-sm font-semibold text-slate-600">
              <input
                type="checkbox"
                checked={selection.allVisibleSelected}
                onChange={selection.toggleAll}
                className={checkboxClass}
              />
              Select all on this page
            </label>
            <ul className="divide-y divide-surface-border border-y border-surface-border">
              {pageRows.map(row => (
                <li key={row.memberId} className="flex items-start gap-3 py-3">
                  <label className="flex items-center justify-center w-11 h-11 -ml-3 -mt-1.5 flex-shrink-0">
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.memberName}`}
                      checked={selection.isSelected(row.memberId)}
                      onChange={() => selection.toggle(row.memberId)}
                      className={checkboxClass}
                    />
                  </label>
                  <div className="min-w-0 flex-1">
                    <MemberCell row={row} duplicate={dupes.has(row.phone?.trim())} />
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-2">
                      <StatusCell row={row} />
                      <span className="text-xs text-slate-500">Last opened: {lastOpenedText(row.lastLogin, now)}</span>
                    </div>
                    <div className="flex items-center justify-end gap-1 mt-2">
                      <PrimaryAction row={row} onAction={handleRowAction} isBusy={isBusy} isPending={isPending} />
                      <RowMenu row={row} onAction={handleRowAction} isBusy={isBusy} isPending={isPending} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="hidden md:block">
            <TableWrap>
              <thead>
                <tr>
                  <Th className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all members on this page"
                      checked={selection.allVisibleSelected}
                      onChange={selection.toggleAll}
                      className={checkboxClass}
                    />
                  </Th>
                  <Th>Member</Th>
                  <Th>Status</Th>
                  <Th>Last opened</Th>
                  <Th className="text-right">Action</Th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map(row => (
                  <Tr key={row.memberId}>
                    <Td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.memberName}`}
                        checked={selection.isSelected(row.memberId)}
                        onChange={() => selection.toggle(row.memberId)}
                        className={checkboxClass}
                      />
                    </Td>
                    <Td><MemberCell row={row} duplicate={dupes.has(row.phone?.trim())} /></Td>
                    <Td><StatusCell row={row} /></Td>
                    <Td className="text-slate-500">{lastOpenedText(row.lastLogin, now)}</Td>
                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <PrimaryAction row={row} onAction={handleRowAction} isBusy={isBusy} isPending={isPending} />
                        <RowMenu row={row} onAction={handleRowAction} isBusy={isBusy} isPending={isPending} />
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </TableWrap>
          </div>

          <div className="flex items-center justify-between pt-4">
            <p className="text-xs text-slate-500">
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
            </p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={safePage === 1}
                aria-label="Previous page"
                className="w-11 h-11 md:w-8 md:h-8 flex items-center justify-center rounded-lg border border-surface-border text-slate-500 hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold text-slate-600 px-2">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={safePage === totalPages}
                aria-label="Next page"
                className="w-11 h-11 md:w-8 md:h-8 flex items-center justify-center rounded-lg border border-surface-border text-slate-500 hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </Card>
  )
}

// ─── Row cells ───────────────────────────────────────────────────────────────

function MemberCell({ row, duplicate }: { row: MemberPortalRow; duplicate: boolean }) {
  return (
    <>
      <Link href={`/owner/members/${row.memberId}`} className="font-semibold text-slate-900 hover:text-brand-600 transition-colors">
        {row.memberName}
      </Link>
      <p className="text-xs text-slate-400 mt-0.5">
        GF{String(row.memberNumber).padStart(4, '0')} · {row.phone}
      </p>
      {duplicate && <p className="text-xs text-amber-700 mt-0.5">Same phone as another member</p>}
    </>
  )
}

function StatusCell({ row }: { row: MemberPortalRow }) {
  const status = appUseStatus(row)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge tone={APP_USE_TONE[status]}>{APP_USE_LABEL[status]}</Badge>
      {row.invitationStatus === 'expired' && <span className="text-xs text-slate-400">Invite expired</span>}
    </div>
  )
}

function PrimaryAction({
  row, onAction, isBusy, isPending,
}: {
  row: MemberPortalRow
  onAction: RowHandler
  isBusy: boolean
  isPending: (key: string) => boolean
}) {
  const primary = primaryAction(row)
  if (!primary) return null
  const pending = isPending(`${row.memberId}:${primary.action}`)
  return (
    <button
      type="button"
      onClick={() => void onAction(row, primary.action)}
      disabled={isBusy}
      className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 rounded-lg bg-brand-500 text-white text-xs font-semibold hover:bg-brand-600 disabled:opacity-60 transition-colors whitespace-nowrap"
    >
      {pending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : primary.icon}
      {primary.label}
    </button>
  )
}

// ─── Bulk action button ──────────────────────────────────────────────────────

function BulkButton({
  label, action, onRun, isPending, isBusy,
}: {
  label: string
  action: MemberBulkAction
  onRun: (action: MemberBulkAction) => Promise<void>
  isPending: (key: string) => boolean
  isBusy: boolean
}) {
  const pending = isPending(action)
  return (
    <button
      type="button"
      onClick={() => onRun(action)}
      disabled={isBusy}
      className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-1.5 bg-surface border border-brand-200 text-brand-700 text-xs font-semibold rounded-lg hover:bg-brand-100/50 disabled:opacity-50 transition-colors"
    >
      {pending && <Loader2 className="w-3 h-3 animate-spin" />}
      {label}
    </button>
  )
}

// ─── Row action dropdown ─────────────────────────────────────────────────────

function RowMenu({
  row, onAction, isBusy, isPending,
}: {
  row: MemberPortalRow
  onAction: RowHandler
  isBusy: boolean
  isPending: (key: string) => boolean
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onDocClick(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    function onEsc(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onEsc)
    }
  }, [open])

  const blocked = appUseStatus(row) === 'blocked'

  // Rarely needed actions sit below the divider in smaller, quieter text.
  const quiet: Array<{ label: string; action: MemberRowAction; icon: React.ReactNode }> = [
    { label: 'Sign out of the app', action: 'force_logout',   icon: <LogOut className="w-3.5 h-3.5" /> },
    { label: 'Reset password',      action: 'reset_password', icon: <KeyRound className="w-3.5 h-3.5" /> },
  ]

  const rowPending = ['suspend_access', ...quiet.map(item => item.action)]
    .some(action => isPending(`${row.memberId}:${action}`))

  function choose(action: MemberRowAction) {
    setOpen(false)
    void onAction(row, action)
  }

  return (
    <div className="relative inline-block text-left" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        disabled={isBusy && !rowPending}
        aria-label={`More actions for ${row.memberName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="w-11 h-11 md:w-8 md:h-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40 transition-colors"
      >
        {rowPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <MoreVertical className="w-4 h-4" />}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-1 w-52 bg-surface-card rounded-xl shadow-lg border border-surface-border py-1"
        >
          {!blocked && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => choose('suspend_access')}
                className="w-full flex items-center gap-2 px-3 py-2.5 text-left text-sm font-medium text-red-600 hover:bg-red-50 transition-colors"
              >
                <Ban className="w-3.5 h-3.5" />
                Block access
              </button>
              <div role="separator" className="my-1 border-t border-surface-border" />
            </>
          )}
          {quiet.map(item => (
            <button
              key={item.action}
              type="button"
              role="menuitem"
              onClick={() => choose(item.action)}
              className="w-full flex items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-slate-500 hover:bg-slate-50 transition-colors"
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
