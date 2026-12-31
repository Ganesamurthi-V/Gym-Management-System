'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2, Search, UserMinus, UserPlus, Users, X } from 'lucide-react'
import { toast } from 'react-hot-toast'
import { GymFlowAPIError } from '@/lib/api/client'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { optimisticErrorMessage, whenReachable } from '@/lib/optimistic/errors'
import { assignMembers, unassignMembers, type Assignments } from './assignments'
import { loadAllMembers } from './loadAllMembers'
import { Pager, clampPage } from '@/components/ui/Pager'

const PAGE_SIZE = 50

interface MemberRow {
  id: string
  name: string
  phone: string
  member_number: number
}

interface Props {
  programId: string
  programName: string
  onClose: () => void
}

type Mode = 'idle' | 'assign_specific' | 'assign_all' | 'deassign'

/** The assignments route answers `{ error: string }`, not the usual error object. */
async function sendAssignments(method: 'POST' | 'DELETE', body: unknown): Promise<{ message: string }> {
  const res = await fetch('/api/programs/assignments', {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.success) {
    const message = typeof json?.error === 'string' ? json.error : undefined
    throw new GymFlowAPIError(res.status, message ? 'ASSIGNMENT_FAILED' : 'UNKNOWN', message ?? `HTTP ${res.status}`)
  }
  return json
}

async function getJson(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

/**
 * A save can outlive the dialog that started it (close, reopen), and each dialog loads its own
 * list, so the outcome is told to whichever dialog for that program is open now.
 */
type Listener = (change: ((value: Assignments) => Assignments) | 'reload') => void
const listeners = new Map<string, Listener>()

export default function AssignMembersModal({ programId, programName, onClose }: Props) {
  const [mode, setMode] = useState<Mode>('idle')
  const [members, setMembers] = useState<MemberRow[]>([])
  const [stored, setStored] = useState<Assignments>({ assigned: [], saving: [] })
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  /** Counts confirmed saves, so a list requested before one of them is not shown after it. */
  const changes = useRef(0)

  // Scoped by program: a save still in flight when the dialog closes is still shown when it reopens.
  const { value, mutate } = useOptimistic(stored, `program-assignments:${programId}`)
  const assignedIds = useMemo(() => new Set(value.assigned), [value.assigned])
  const savingIds = useMemo(() => new Set(value.saving), [value.saving])

  // What a failed save may safely restore depends on where the owner is by then.
  const alive = useRef(true)
  const modeRef = useRef(mode)
  modeRef.current = mode
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const loadAssigned = useCallback(async (): Promise<string[]> => {
    for (;;) {
      const before = changes.current
      const json = await getJson(`/api/programs/assignments?programId=${programId}`)
      if (before === changes.current) return json?.memberIds ?? []
    }
  }, [programId])

  // Load members + current assignments on open
  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      setLoadFailed(false)
      try {
        const allMembers = await loadAllMembers<MemberRow>(getJson, () => cancelled)
        const assigned = await loadAssigned()

        if (cancelled) return

        setMembers(allMembers)
        setStored({ assigned, saving: [] })
      } catch {
        if (!cancelled) setLoadFailed(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => { cancelled = true }
  }, [loadAssigned, attempt])

  useEffect(() => {
    listeners.set(programId, change => {
      if (change !== 'reload') {
        changes.current++
        return setStored(change)
      }
      loadAssigned().then(assigned => setStored({ assigned, saving: [] })).catch(() => {})
    })
    return () => {
      listeners.delete(programId)
    }
  }, [programId, loadAssigned])

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const selectAllUnassigned = useCallback(() => {
    const unassigned = members.filter(m => !assignedIds.has(m.id) && !savingIds.has(m.id))
    setSelectedIds(new Set(unassigned.map(m => m.id)))
  }, [members, assignedIds, savingIds])

  const selectAllAssigned = useCallback(() => {
    const assigned = members.filter(m => assignedIds.has(m.id) && !savingIds.has(m.id))
    setSelectedIds(new Set(assigned.map(m => m.id)))
  }, [members, assignedIds, savingIds])

  const deselectAll = useCallback(() => {
    setSelectedIds(new Set())
  }, [])

  /**
   * Shows the change and goes straight back to the start of the dialog, so more members can be
   * picked while this batch saves. A failure undoes this batch only and picks it again.
   */
  function save(ids: string[], removing: boolean) {
    const from = mode
    const change = removing ? unassignMembers : assignMembers
    const body = removing
      ? { programId, memberIds: ids }
      : from === 'assign_all'
        ? { programId, mode: 'all', memberIds: [] }
        : { programId, mode: 'specific', memberIds: ids }

    setSaveError(null)
    resetToIdle()
    void mutate({
      key: `${removing ? 'remove' : 'add'}:${ids.join(',')}`,
      apply: v => change(v, ids, true),
      commit: async () => {
        const json = await sendAssignments(removing ? 'DELETE' : 'POST', body)
        listeners.get(programId)?.(v => change(v, ids))
        return json
      },
      confirm: () => v => change(v, ids),
      onSuccess: json => toast.success(json.message),
      onRollback: err => {
        // A lost reply may have been saved after all, and only the server knows.
        void whenReachable(err).then(() => listeners.get(programId)?.('reload'))
        if (!alive.current || modeRef.current !== 'idle') return false
        setMode(from)
        setSelectedIds(new Set(from === 'assign_all' ? [] : ids))
        setSaveError(optimisticErrorMessage(err))
        return true
      },
    })
  }

  function handleAssign() {
    // "All" is shown as every member loaded here; the server assigns every member of the gym.
    save(mode === 'assign_all' ? members.map(m => m.id) : [...selectedIds], false)
  }

  function handleDeassign() {
    if (selectedIds.size === 0) return
    save([...selectedIds], true)
  }

  const filtered = members.filter(m => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (
      m.name.toLowerCase().includes(q) ||
      m.phone.includes(q) ||
      String(m.member_number).includes(q)
    )
  })

  const unassignedFiltered = filtered.filter(m => !assignedIds.has(m.id))
  const assignedFiltered = filtered.filter(m => assignedIds.has(m.id))

  // One page is drawn: ticking a box with thousands of members on screen froze the dialog. "Select all" still means all.
  const before = mode === 'deassign' ? 0 : unassignedFiltered.length
  const total = before + assignedFiltered.length
  const shownPage = clampPage(page, total, PAGE_SIZE)
  const from = (shownPage - 1) * PAGE_SIZE
  const shownUnassigned = unassignedFiltered.slice(from, from + PAGE_SIZE)
  const shownAssigned = assignedFiltered.slice(Math.max(0, from - before), Math.max(0, from + PAGE_SIZE - before))

  function resetToIdle() { setMode('idle'); setSelectedIds(new Set()); setSearch(''); setPage(1) }

  return (
    <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-ink-900/40 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-surface rounded-2xl w-full max-w-lg shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[85dvh]">

        {/* Header */}
        <div className="flex items-start justify-between p-5 border-b border-slate-100 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
              mode === 'deassign' ? 'bg-red-50 text-red-600' : 'bg-brand-50 text-brand-600'
            }`}>
              {mode === 'deassign' ? <UserMinus className="w-5 h-5" /> : <UserPlus className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                {mode === 'deassign' ? 'Remove Members' : 'Assign Members'}
              </h3>
              <p className="text-sm text-slate-500 mt-0.5 line-clamp-1">{programName}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">

          {saveError && <p role="alert" className="text-sm font-medium text-red-600">{saveError}</p>}

          {loadFailed ? (
            <div className="text-center py-10">
              <p role="alert" className="text-sm text-slate-500 mb-3">We could not load your members.</p>
              <button
                type="button"
                onClick={() => setAttempt(n => n + 1)}
                className="px-4 py-2 rounded-xl bg-brand-50 text-brand-700 text-sm font-bold"
              >
                Try again
              </button>
            </div>
          ) : loading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-brand-500" />
              <p className="text-sm text-slate-500">Loading members...</p>
            </div>
          ) : mode === 'idle' ? (
            /* ─── Mode selection ─────────────────────────────────────────── */
            <div className="space-y-3">
              <p className="text-sm text-slate-600 mb-4">
                What would you like to do?
              </p>

              <button
                type="button"
                onClick={() => setMode('assign_all')}
                className="w-full flex items-center gap-4 p-4 rounded-xl border border-slate-200 hover:border-brand-300 hover:bg-brand-50/50 transition-all text-left group"
              >
                <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center flex-shrink-0 group-hover:bg-emerald-100 transition-colors">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">Assign to All Members</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    All {members.length} members will get this program
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode('assign_specific')}
                className="w-full flex items-center gap-4 p-4 rounded-xl border border-slate-200 hover:border-brand-300 hover:bg-brand-50/50 transition-all text-left group"
              >
                <div className="w-10 h-10 bg-brand-50 text-brand-600 rounded-xl flex items-center justify-center flex-shrink-0 group-hover:bg-brand-100 transition-colors">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">Select Specific Members</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Pick individual members to assign
                  </p>
                </div>
              </button>

              {assignedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setMode('deassign')}
                  className="w-full flex items-center gap-4 p-4 rounded-xl border border-red-100 hover:border-red-300 hover:bg-red-50/50 transition-all text-left group"
                >
                  <div className="w-10 h-10 bg-red-50 text-red-600 rounded-xl flex items-center justify-center flex-shrink-0 group-hover:bg-red-100 transition-colors">
                    <UserMinus className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900">Remove Assigned Members</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Deassign members from this program ({assignedIds.size} currently assigned)
                    </p>
                  </div>
                </button>
              )}

              {assignedIds.size > 0 && (
                <div className="mt-4 rounded-xl bg-slate-50 border border-slate-100 px-4 py-3">
                  <p className="text-xs font-semibold text-slate-500">
                    Currently assigned: <span className="text-brand-600">{assignedIds.size} member{assignedIds.size === 1 ? '' : 's'}</span>
                    {value.saving.length > 0 && <span aria-busy="true"> (saving...)</span>}
                  </p>
                </div>
              )}
              {assignedIds.size === 0 && value.saving.length > 0 && (
                <p className="text-xs font-semibold text-slate-500" aria-busy="true">Saving...</p>
              )}
            </div>

          ) : mode === 'assign_all' ? (
            /* ─── Confirm assign all ─────────────────────────────────────── */
            <div className="text-center py-6">
              <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <Users className="w-7 h-7" />
              </div>
              <p className="text-base font-bold text-slate-900">Assign to all {members.length} members?</p>
              <p className="text-sm text-slate-500 mt-2 max-w-xs mx-auto">
                Every current member in your gym will be assigned to <span className="font-semibold">{programName}</span>.
                Members already assigned will not be duplicated.
              </p>
            </div>

          ) : mode === 'deassign' ? (
            /* ─── De-assign: select members to remove ─────────────────────── */
            <>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search assigned members..."
                  value={search}
                  onChange={e => { setSearch(e.target.value); setPage(1) }}
                  className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm placeholder:text-slate-400 focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-500/20 transition-all"
                />
              </div>

              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">
                  {selectedIds.size} selected for removal
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={selectAllAssigned}
                    className="text-xs font-semibold text-red-600 hover:text-red-700"
                  >
                    Select all
                  </button>
                  {selectedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={deselectAll}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-700"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div key={shownPage} className="space-y-1 max-h-[40dvh] overflow-y-auto -mx-1 px-1">
                {assignedFiltered.length === 0 && (
                  <p className="text-sm text-slate-400 text-center py-6">
                    {search ? 'No matching assigned members' : 'No members assigned yet'}
                  </p>
                )}

                {shownAssigned.map(m => (
                  <label
                    key={m.id}
                    className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer transition-colors ${
                      selectedIds.has(m.id)
                        ? 'bg-red-50 border border-red-200'
                        : 'hover:bg-slate-50 border border-transparent'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(m.id)}
                      onChange={() => toggleSelect(m.id)}
                      disabled={savingIds.has(m.id)}
                      className="sr-only"
                    />
                    <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
                      selectedIds.has(m.id)
                        ? 'bg-red-500 border-red-500 text-white'
                        : 'border-slate-300'
                    }`}>
                      {selectedIds.has(m.id) && <X className="w-3 h-3" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-800 truncate">{m.name}</p>
                      <p className="text-xs text-slate-400">GF{String(m.member_number).padStart(4, '0')} · {m.phone}</p>
                    </div>
                    {savingIds.has(m.id) && <span className="text-xs font-semibold text-slate-500">Saving...</span>}
                  </label>
                ))}
              </div>
              <Pager page={shownPage} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
            </>

          ) : (
            /* ─── Assign specific members ─────────────────────────────────── */
            <>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search by name, phone, or ID..."
                  value={search}
                  onChange={e => { setSearch(e.target.value); setPage(1) }}
                  className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm placeholder:text-slate-400 focus:outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-500/20 transition-all"
                />
              </div>

              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">
                  {selectedIds.size} selected
                  {assignedIds.size > 0 && ` · ${assignedIds.size} already assigned`}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={selectAllUnassigned}
                    className="text-xs font-semibold text-brand-600 hover:text-brand-700"
                  >
                    Select all
                  </button>
                  {selectedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={deselectAll}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-700"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div key={shownPage} className="space-y-1 max-h-[40dvh] overflow-y-auto -mx-1 px-1">
                {unassignedFiltered.length === 0 && assignedFiltered.length === 0 && (
                  <p className="text-sm text-slate-400 text-center py-6">No members found</p>
                )}

                {shownUnassigned.map(m => (
                  <label
                    key={m.id}
                    className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer transition-colors ${savingIds.has(m.id) ? 'opacity-60' : ''} ${
                      selectedIds.has(m.id)
                        ? 'bg-brand-50 border border-brand-200'
                        : 'hover:bg-slate-50 border border-transparent'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(m.id)}
                      onChange={() => toggleSelect(m.id)}
                      disabled={savingIds.has(m.id)}
                      className="sr-only"
                    />
                    <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
                      selectedIds.has(m.id)
                        ? 'bg-brand-500 border-brand-500 text-white'
                        : 'border-slate-300'
                    }`}>
                      {selectedIds.has(m.id) && <Check className="w-3 h-3" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-800 truncate">{m.name}</p>
                      <p className="text-xs text-slate-400">GF{String(m.member_number).padStart(4, '0')} · {m.phone}</p>
                    </div>
                    {savingIds.has(m.id) && <span className="text-xs font-semibold text-slate-500">Saving...</span>}
                  </label>
                ))}

                {shownAssigned.length > 0 && (
                  <>
                    <div className="pt-3 pb-1 px-1">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Already Assigned</p>
                    </div>
                    {shownAssigned.map(m => (
                      <div
                        key={m.id}
                        className="flex items-center gap-3 p-3 rounded-xl opacity-50"
                      >
                        <div className="w-5 h-5 rounded-md bg-emerald-100 border-2 border-emerald-300 flex items-center justify-center flex-shrink-0">
                          <Check className="w-3 h-3 text-emerald-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-slate-600 truncate">{m.name}</p>
                          <p className="text-xs text-slate-400">GF{String(m.member_number).padStart(4, '0')} · {m.phone}</p>
                        </div>
                        {savingIds.has(m.id) && <span className="text-xs font-semibold text-slate-500">Saving...</span>}
                      </div>
                    ))}
                  </>
                )}
              </div>
              <Pager page={shownPage} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
            </>
          )}
        </div>

        {/* Footer */}
        {mode !== 'idle' && (
          <div className="flex gap-3 p-5 border-t border-slate-100 flex-shrink-0">
            <button
              type="button"
              onClick={() => { setSaveError(null); resetToIdle() }}
              className="flex-1 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-100 transition-colors disabled:opacity-50"
            >
              Back
            </button>

            {mode === 'deassign' ? (
              <button
                type="button"
                onClick={handleDeassign}
                disabled={selectedIds.size === 0}
                className="flex-1 py-2.5 rounded-xl bg-red-500 text-white font-bold text-sm hover:bg-red-700 transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <UserMinus className="w-4 h-4" /> Remove {selectedIds.size}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleAssign}
                disabled={mode === 'assign_specific' ? selectedIds.size === 0 : members.length === 0}
                className="flex-1 py-2.5 rounded-xl bg-brand-500 text-white font-bold text-sm hover:bg-brand-600 transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {mode === 'assign_all' ? (
                  <><Users className="w-4 h-4" /> Assign All</>
                ) : (
                  <><UserPlus className="w-4 h-4" /> Assign {selectedIds.size}</>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
