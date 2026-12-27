'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  MoreVertical, Loader2, ChevronLeft, ChevronRight, Users,
  Send, RefreshCw, Ban, CheckCircle2,
} from 'lucide-react'
import { toast } from 'react-hot-toast'
import type { MemberBulkAction, MemberRowAction } from '@/types/member-app'
import { memberRowAction, memberBulkAction } from '@/app/owner/member-app/actions'
import { cn } from '@/lib/utils'
import type { useOptimistic } from '@/lib/hooks/useOptimistic'
import { ActionError } from '@/lib/optimistic/errors'
import { applyRowAction, markBusy, unwrapMessage, type PortalRow as MemberPortalRow } from '../utils/optimistic'
import { useFilteredRows, useRowSelection, useTableFilters } from '../hooks/useMemberAppFilters'
import {
  APP_USE_LABEL, APP_USE_TONE, appUseStatus, duplicatePhones, lastOpenedText,
} from '../utils/appStatus'
import type { AppUseStatus } from '../utils/appStatus'
import { Badge, Card, EmptyState, SearchInput, TableWrap, Td, Th, Tr } from './ui'

const PAGE_SIZE = 8

/** No answer to a send does not mean nothing was sent, so "undone, try again" would invite a second message. */
function warnMaybeSent(err: unknown): boolean {
  if (err instanceof ActionError) return false
  toast.error('No answer, so some invitations may already be sent. Check the list before sending again.')
  return true
}

type FilterId = 'all' | AppUseStatus

const FILTER_ORDER: readonly AppUseStatus[] = ['using', 'invited', 'not_invited', 'blocked']

type RowHandler = (row: MemberPortalRow, action: MemberRowAction) => void

type Optimistic = ReturnType<typeof useOptimistic<MemberPortalRow[]>>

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

export default function MemberPortalTable({
  rows,
  mutate,
  isPending,
}: {
  /** Server rows plus the changes still being saved; the summary card shows the same ones. */
  rows: MemberPortalRow[]
  mutate: Optimistic['mutate']
  isPending: Optimistic['isPending']
}) {
  const [page, setPage] = useState(1)
  const [filter, setFilter] = useState<FilterId>('all')
  const filters = useTableFilters<AppUseStatus>()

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

  function handleRowAction(row: MemberPortalRow, action: MemberRowAction) {
    const ids = [row.memberId]
    const invite = action === 'send_invitation' || action === 'resend_invitation'
    void mutate({
      key: `member:${row.memberId}`,
      // Only the server and WhatsApp know whether an invitation went out: show "Sending", not "Invited".
      apply: list => (invite ? markBusy(list, ids, 'sending') : markBusy(applyRowAction(list, ids, action), ids, 'saving')),
      serverAction: true,
      commit: async () => {
        const result = await memberRowAction(action, row.memberId)
        // An invitation can be created although WhatsApp did not confirm it; that row did change.
        if (!result.success && !result.invitationCreated) throw new ActionError(result.message)
        return result
      },
      confirm: () => list => applyRowAction(list, ids, action),
      onSuccess: result => (result.success ? toast.success(result.message) : toast.error(result.message)),
      onRollback: err => invite && warnMaybeSent(err),
    })
  }

  function handleBulk(action: MemberBulkAction) {
    const ids = [...selection.selected]
    const sending = action === 'bulk_send_invitation'
    selection.clear()
    void mutate({
      key: action,
      apply: list =>
        sending ? markBusy(list, ids, 'sending') : markBusy(applyRowAction(list, ids, 'suspend_access'), ids, 'saving'),
      serverAction: true,
      commit: async () => {
        const result = await memberBulkAction(action, ids)
        return sending && result.invitationCreated ? result : unwrapMessage(result)
      },
      // Invitation outcomes differ per member and the result only has totals, so the
      // statuses come from the refreshed server rows.
      confirm: () => list => (sending ? list : applyRowAction(list, ids, 'suspend_access')),
      onSuccess: result => (result.success ? toast.success(result.message) : toast.error(result.message)),
      onRollback: err => {
        // Not picked again: one more tap would message everyone twice.
        if (sending && warnMaybeSent(err)) return true
        selection.restore(ids)
        return false
      },
    })
  }

  const selectionBusy = rows.some(r => r.busy && selection.isSelected(r.memberId))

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
          <BulkButton label="Send invitation" action="bulk_send_invitation" onRun={handleBulk} isPending={isPending} disabled={selectionBusy} />
          <BulkButton label="Block" action="bulk_suspend" onRun={handleBulk} isPending={isPending} disabled={selectionBusy} />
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
          {/* Phone and tablet: one card per member; a 5-column table does not fit there. */}
          <div className="lg:hidden">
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
                      <PrimaryAction row={row} onAction={handleRowAction} />
                      <RowMenu row={row} onAction={handleRowAction} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="hidden lg:block">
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
                        <PrimaryAction row={row} onAction={handleRowAction} />
                        <RowMenu row={row} onAction={handleRowAction} />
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
      {row.busy && (
        <span className="text-xs font-semibold text-slate-500">{row.busy === 'sending' ? 'Sending...' : 'Saving...'}</span>
      )}
    </div>
  )
}

function PrimaryAction({ row, onAction }: { row: MemberPortalRow; onAction: RowHandler }) {
  const primary = primaryAction(row)
  if (!primary) return null
  return (
    <button
      type="button"
      onClick={() => onAction(row, primary.action)}
      disabled={Boolean(row.busy)}
      aria-busy={Boolean(row.busy)}
      className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 rounded-lg bg-brand-500 text-white text-xs font-semibold hover:bg-brand-600 disabled:opacity-60 transition-colors whitespace-nowrap"
    >
      {row.busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : primary.icon}
      {primary.label}
    </button>
  )
}

// ─── Bulk action button ──────────────────────────────────────────────────────

function BulkButton({
  label, action, onRun, isPending, disabled,
}: {
  label: string
  action: MemberBulkAction
  onRun: (action: MemberBulkAction) => void
  isPending: (key: string) => boolean
  /** A selected row is still being saved. */
  disabled: boolean
}) {
  const pending = isPending(action)
  return (
    <button
      type="button"
      onClick={() => onRun(action)}
      disabled={disabled || pending}
      aria-busy={pending}
      className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-1.5 bg-surface border border-brand-200 text-brand-700 text-xs font-semibold rounded-lg hover:bg-brand-100/50 disabled:opacity-50 transition-colors"
    >
      {pending && <Loader2 className="w-3 h-3 animate-spin" />}
      {label}
    </button>
  )
}

// ─── Row action dropdown ─────────────────────────────────────────────────────

function RowMenu({
  row, onAction,
}: {
  row: MemberPortalRow
  onAction: RowHandler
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

  // "Sign out of the app" and "Reset password" were removed: the server never implemented them.
  const rowPending = Boolean(row.busy)

  // "Block access" is the only item left, so a blocked row has nothing to show.
  if (blocked && !rowPending) return null

  function choose(action: MemberRowAction) {
    setOpen(false)
    onAction(row, action)
  }

  return (
    <div className="relative inline-block text-left" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        disabled={rowPending}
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
            </>
          )}
        </div>
      )}
    </div>
  )
}
