'use client'

import { useState, Suspense, useEffect, useDeferredValue, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import posthog from 'posthog-js'
import { toast } from 'react-hot-toast'
import Link from 'next/link'
import { Search, Plus, MessageCircle, Upload, ChevronRight, Edit2, Hash, Users, Check, X, AlertCircle, Filter, Zap, CreditCard, Target, Calendar, Download, Lock, Tag } from 'lucide-react'
import { buildWhatsAppLink, formatDate, cn, isValidPhone } from '@/lib/utils'
import type { MemberWithStatus } from '@/types'
import { formatMemberId } from '@/types'

import { loadMoreMembersAction, exportMembersToExcelAction } from './actions'
import { useGymRealtime } from '@/lib/hooks/useGymRealtime'
import { tourAttr } from '@/lib/tours/anchors'
import { LockedAddMember, useMemberCapped } from '@/components/layout/MemberCap'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { api, GymFlowAPIError } from '@/lib/api/client'
import { ActionError } from '@/lib/optimistic/errors'
import { appendRows, MEMBERS_SCOPE, patchMembers, plainError, type MembersData } from '@/lib/optimistic/members'

interface Props {
  members: MemberWithStatus[]
  gymId: string
  totalCount: number
  /** Trial/Free gym at the 50-member import cap; computed server-side, the API still enforces it. */
  importBlocked?: boolean
}

type FilterType = 'all' | 'active' | 'expiring' | 'expired'

export function MembersClient({ members, gymId, totalCount, importBlocked }: Props) {
  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-500">Loading members...</div>}>
      <MembersContent members={members} gymId={gymId} totalCount={totalCount} importBlocked={importBlocked} />
    </Suspense>
  )
}

function MembersContent({ members, gymId, totalCount, importBlocked }: Props) {
  const memberCapped = useMemberCapped()
  const searchParams = useSearchParams()

  // Auto-refresh when members/memberships change in this gym (realtime).
  useGymRealtime(gymId, ['members', 'memberships'])
  const [search, setSearch] = useState('')
  const [idSearch, setIdSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const deferredIdSearch = useDeferredValue(idSearch)
  
  // Read initial filter from URL if present
  const urlFilter = searchParams.get('filter') as FilterType | null
  const validFilters: FilterType[] = ['all', 'active', 'expiring', 'expired']
  const [filter, setFilter] = useState<FilterType>(
    urlFilter && validFilters.includes(urlFilter) ? urlFilter : 'all'
  )

  useEffect(() => {
    if (urlFilter && validFilters.includes(urlFilter)) {
      setFilter(urlFilter)
    }
  }, [urlFilter])
  
  const [showAdvFilterModal, setShowAdvFilterModal] = useState(false)
  const [showExportModal, setShowExportModal] = useState(false)
  const [exportFrom, setExportFrom] = useState('')
  const [exportTo, setExportTo] = useState('')
  const [exportStatus, setExportStatus] = useState<FilterType | 'all'>('all')
  const [advFilters, setAdvFilters] = useState({
    quick: null as string | null,
    status: [] as string[],
    plan: 'all',
    paymentStatus: 'all',
    gender: 'all',
    joined: 'all',
    ageRange: 'all',
  })
  // Load More state
  const [loadedRows, setLoadedRows] = useState(members)
  // useState(members) only reads the prop on the FIRST render. After
  // router.refresh() (or a return to this page) the server sends a fresh
  // `members` array, but without this the list kept showing the old rows and
  // counts. Adjusting state during render (rather than in an effect) swaps the
  // data in the same pass, so there is no flash of stale rows. Rows appended by
  // "Load Next 200" are dropped on refresh; the user can load them again.
  const [prevMembers, setPrevMembers] = useState(members)
  if (members !== prevMembers) {
    setPrevMembers(members)
    setLoadedRows(members)
  }
  const [loadingMore, setLoadingMore] = useState(false)

  // Changes made here, or started on the detail / edit pages, are applied over the rows held
  // here, "Load more" pages included.
  const serverData = useMemo<MembersData>(() => ({ rows: loadedRows, total: totalCount }), [loadedRows, totalCount])
  const { value, mutate, isPending } = useOptimistic(serverData, MEMBERS_SCOPE)
  const membersList = value.rows
  const total = value.total
  const hasMore = membersList.length < total
  const fixing = isPending('fix-duplicates')

  // Issue 5 fix: Memoize duplicate detection to avoid recalculation on every render
  const duplicateIds = useMemo(() => {
    const numCount = membersList.reduce((acc, m) => {
      if (m.member_number != null) acc[m.member_number] = (acc[m.member_number] ?? 0) + 1
      return acc
    }, {} as Record<number, number>)
    return new Set(Object.entries(numCount).filter(([, c]) => c > 1).map(([id]) => Number(id)))
  }, [membersList])

  function fixDuplicates() {
    // Issue 6 fix: Batch all updates in one RPC call instead of N sequential UPDATE calls
    // Use membersList (all loaded members) rather than the initial `members` prop,
    // so duplicates among "Load More"-fetched rows are also renumbered.
    const sorted = [...membersList].sort((a, b) => (a.member_number ?? 0) - (b.member_number ?? 0))
    const finalized = new Set<number>()
    const updates: { id: string; newNum: number }[] = []

    for (const m of sorted) {
      const num = m.member_number ?? 0
      if (!finalized.has(num)) {
        finalized.add(num)
      } else {
        let next = num + 1
        while (finalized.has(next)) next++
        finalized.add(next)
        updates.push({ id: m.id, newNum: next })
      }
    }

    if (updates.length === 0) return
    const fieldsById = Object.fromEntries(updates.map(u => [u.id, { member_number: u.newNum }]))
    mutate({
      key: 'fix-duplicates',
      apply: (data) => patchMembers(data, fieldsById),
      commit: async () => {
        const res = await api.post<{ success: boolean; error?: { code: string; message: string } }>('/api/members/fix-duplicates', { updates })
        // A partial failure is answered with 207, which counts as OK.
        if (!res.success) throw new GymFlowAPIError(207, res.error?.code ?? 'UNKNOWN', res.error?.message ?? '')
      },
      onSuccess: () => toast.success('Duplicate IDs fixed successfully!'),
    })
  }

  async function loadMore() {
    setLoadingMore(true)
    try {
      const res = await loadMoreMembersAction(gymId, loadedRows.length, 200)
      if (res.success && res.data) {
        setLoadedRows(prev => appendRows(prev, res.data!))
      } else {
        toast.error(res.error || 'Failed to load more members')
      }
    } catch (err) {
      toast.error(plainError(err, 'Could not load more members'))
    } finally {
      setLoadingMore(false)
    }
  }

  const uniquePlans = useMemo(() => 
    Array.from(new Set(membersList.map(m => m.latest_membership?.plan).filter(Boolean))) as string[],
    [membersList]
  )

  // Issue 5 fix: Memoize filtered results to avoid expensive recomputation on every render
  const filtered = useMemo(() => 
    membersList
      .filter((m) => {
        const matchesSearch = m.name.toLowerCase().includes(deferredSearch.toLowerCase()) || m.phone.includes(deferredSearch)
        const matchesId = deferredIdSearch === '' || (m.member_number != null && formatMemberId(m.member_number).toLowerCase().includes(deferredIdSearch.toLowerCase()))
        const matchesFilter = filter === 'all' || m.status === filter
        
        let matchesAdv = true
        
        // Quick Filters
        if (advFilters.quick === 'active_expiring') {
          if (m.status !== 'active' && m.status !== 'expiring') matchesAdv = false
        } else if (advFilters.quick === 'unpaid') {
          if (!((m.pending_amount ?? 0) > 0)) matchesAdv = false
        } else if (advFilters.quick === 'new') {
          const dateStr = m.latest_membership?.start_date || m.created_at
          const joinedDate = new Date(dateStr)
          const now = new Date()
          const isNew = joinedDate.getMonth() === now.getMonth() && joinedDate.getFullYear() === now.getFullYear()
          if (!isNew) matchesAdv = false
        }
        
        // Status
        if (advFilters.status.length > 0) {
          if (!advFilters.status.includes(m.status)) matchesAdv = false
        }
        
        // Plan
        if (advFilters.plan !== 'all') {
          if (!m.latest_membership?.plan || m.latest_membership.plan !== advFilters.plan) matchesAdv = false
        }
        
        // Payment Status
        if (advFilters.paymentStatus === 'fully') {
          if ((m.pending_amount ?? 0) > 0) matchesAdv = false
        } else if (advFilters.paymentStatus === 'partial') {
          const total = m.latest_membership?.amount ?? 0
          const pending = m.pending_amount ?? 0
          if (!(pending > 0 && total > pending)) matchesAdv = false
        } else if (advFilters.paymentStatus === 'unpaid') {
          const total = m.latest_membership?.amount ?? 0
          const pending = m.pending_amount ?? 0
          if (!(pending > 0 && pending >= total)) matchesAdv = false
        }
        
        // Age Range
        if (advFilters.ageRange !== 'all') {
          const ageStr = String(m.age || '').replace(/[^0-9]/g, '')
          const age = ageStr ? Number(ageStr) : null
          if (!age) matchesAdv = false
          else if (advFilters.ageRange === 'under18' && age >= 18) matchesAdv = false
          else if (advFilters.ageRange === '18-30' && (age < 18 || age > 30)) matchesAdv = false
          else if (advFilters.ageRange === '31-50' && (age < 31 || age > 50)) matchesAdv = false
          else if (advFilters.ageRange === 'above50' && age <= 50) matchesAdv = false
        }
        
        // Gender
        if (advFilters.gender !== 'all') {
          const g = m.gender?.toLowerCase()
          const isMale = g === 'male' || g === 'm'
          const isFemale = g === 'female' || g === 'f'
          if (advFilters.gender === 'male' && !isMale) matchesAdv = false
          if (advFilters.gender === 'female' && !isFemale) matchesAdv = false
        }
        
        // Joined — parse as local date (YYYY-MM-DD) to avoid UTC midnight shifting the day
        if (advFilters.joined !== 'all') {
          const dateStr = m.join_date
          if (!dateStr) {
            matchesAdv = false
          } else {
            const [y, mo, d] = dateStr.split('-').map(Number)
            const joinedDate = new Date(y, mo - 1, d)
            const now = new Date()

            if (advFilters.joined === 'today') {
              if (
                joinedDate.getFullYear() !== now.getFullYear() ||
                joinedDate.getMonth() !== now.getMonth() ||
                joinedDate.getDate() !== now.getDate()
              ) matchesAdv = false
            } else if (advFilters.joined === 'this-month') {
              if (
                joinedDate.getMonth() !== now.getMonth() ||
                joinedDate.getFullYear() !== now.getFullYear()
              ) matchesAdv = false
            } else if (advFilters.joined === 'last-3-months') {
              const threeMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate())
              if (joinedDate < threeMonthsAgo || joinedDate > now) matchesAdv = false
            } else if (advFilters.joined === 'last-6-months') {
              const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate())
              if (joinedDate < sixMonthsAgo || joinedDate > now) matchesAdv = false
            }
          }
        }
        
        return matchesSearch && matchesId && matchesFilter && matchesAdv
      })
      .sort((a, b) => {
        if (deferredIdSearch !== '') return (a.member_number ?? 0) - (b.member_number ?? 0)
        return 0
      }),
    [membersList, deferredSearch, deferredIdSearch, filter, advFilters]
  )

  const counts = useMemo(() => ({
    all:      membersList.length,
    active:   membersList.filter(m => m.status === 'active').length,
    expiring: membersList.filter(m => m.status === 'expiring').length,
    expired:  membersList.filter(m => m.status === 'expired').length,
    overdue:  membersList.filter(m => (m.pending_amount ?? 0) > 0).length,
  }), [membersList])

  const filterConfig: { key: FilterType; label: string; activeClass: string }[] = [
    { key: 'all',      label: 'All',      activeClass: 'bg-emphasis text-emphasis-fg' },
    { key: 'active',   label: 'Active',   activeClass: 'bg-emerald-500 text-white' },
    { key: 'expiring', label: 'Expiring', activeClass: 'bg-amber-500 text-white' },
    { key: 'expired',  label: 'Expired',  activeClass: 'bg-red-500 text-white' },
  ]

  const statusConfig = {
    active:   { label: 'Active',   cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    expiring: { label: 'Expiring', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    expired:  { label: 'Expired',  cls: 'bg-red-50 text-red-600 border-red-200' },
  }

  const avatarColors = {
    active:   'bg-emerald-500',
    expiring: 'bg-amber-500',
    expired:  'bg-red-400',
  }

  const [exporting, setExporting] = useState(false)
  async function exportExcel() {
    setExporting(true)
    const tid = toast.loading("Generating Excel in the cloud...")
    try {
      const res = await exportMembersToExcelAction(gymId, exportStatus, exportFrom, exportTo)
      if (!res.success) throw new ActionError(res.error || 'Could not export members')
      
      const binaryString = window.atob(res.fileBase64!)
      const bytes = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i)
      }
      const blob = new Blob([bytes.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `gymflow-members-${formatDate(new Date().toISOString())}.xlsx`
      a.click()
      URL.revokeObjectURL(url)

      posthog.capture('member_export_downloaded', {
        member_count: res.count,
        status_filter: exportStatus,
      })
      toast.success(`Exported ${res.count} members successfully!`, { id: tid })
      setShowExportModal(false)
    } catch (err: any) {
      // Only our own messages: Next.js has its own English for a failed server action.
      toast.error(plainError(err, 'Could not export members. Please try again.'), { id: tid })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-4 md:space-y-5 w-full">
      {/* Page header */}
      <div className="flex flex-col xs:flex-row xs:items-start sm:items-center justify-between gap-3">
        <h1 className="text-lg sm:text-xl md:text-2xl font-bold text-slate-900">Members</h1>
        <div className="flex items-center gap-1.5 xs:gap-2 flex-wrap">
          <Link href="/owner/plans" aria-label="Plans" className="flex items-center gap-1.5 px-2.5 xs:px-3 py-2 text-xs sm:text-sm font-medium text-slate-600 bg-surface border border-slate-200 rounded-lg hover:bg-slate-50 transition-all focus:outline-none focus:ring-2 focus:ring-brand-500">
            <Tag className="w-3.5 h-3.5 xs:w-4 xs:h-4" />
            <span>Plans</span>
          </Link>
          <button
            onClick={() => setShowAdvFilterModal(true)}
            {...tourAttr('membersAdvancedFilter')}
            className="flex items-center gap-1.5 px-2.5 xs:px-3 py-2 text-xs sm:text-sm font-medium text-slate-600 bg-surface border border-slate-200 rounded-lg hover:bg-slate-50 transition-all focus:outline-none focus:ring-2 focus:ring-brand-500"
          >
            <Filter className="w-3.5 h-3.5 xs:w-4 xs:h-4" />
            <span className="hidden xs:inline">Advanced</span>
            <span className="xs:hidden">Filter</span>
            {Object.values(advFilters).filter(v => v !== 'all' && v !== null && (Array.isArray(v) ? v.length > 0 : true)).length > 0 && (
              <span className="w-4 h-4 bg-brand-500 text-white text-xs rounded-full flex items-center justify-center font-bold">
                !
              </span>
            )}
          </button>
          <button onClick={() => setShowExportModal(true)} {...tourAttr('membersExport')} className="flex items-center gap-1.5 px-2.5 xs:px-3 py-2 text-xs sm:text-sm font-medium text-slate-600 bg-surface border border-slate-200 rounded-lg hover:bg-slate-50 transition-all">
            <Upload className="w-3.5 h-3.5 xs:w-4 xs:h-4" />
            <span className="hidden sm:inline">Export</span>
          </button>
          <Link href={importBlocked ? '/owner/subscription' : '/owner/import'} {...tourAttr('membersImport')} className={importBlocked
            ? 'flex items-center gap-1.5 px-2.5 xs:px-3 py-2 text-xs sm:text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-all'
            : 'flex items-center gap-1.5 px-2.5 xs:px-3 py-2 text-xs sm:text-sm font-medium text-slate-600 bg-surface border border-slate-200 rounded-lg hover:bg-slate-50 transition-all'}>
            <Download className="w-3.5 h-3.5 xs:w-4 xs:h-4" />
            <span className="hidden sm:inline">{importBlocked ? 'Upgrade to import' : 'Import'}</span>
          </Link>
          <Link href="/owner/members/bulk-edit" {...tourAttr('membersBulkEdit')} className="hidden md:flex items-center gap-1.5 px-2.5 xs:px-3 py-2 text-xs sm:text-sm font-medium text-slate-600 bg-surface border border-slate-200 rounded-lg hover:bg-slate-50 transition-all">
            <Edit2 className="w-3.5 h-3.5 xs:w-4 xs:h-4" />
            <span>Edit Members</span>
          </Link>
          <Link href="/owner/members/attendance" {...tourAttr('membersAttendanceLog')} className="hidden md:flex items-center gap-1.5 px-2.5 xs:px-3 py-2 text-xs sm:text-sm font-medium text-slate-600 bg-surface border border-slate-200 rounded-lg hover:bg-slate-50 transition-all">
            <Calendar className="w-3.5 h-3.5 xs:w-4 xs:h-4" />
            <span>Attendance Log</span>
          </Link>
          {memberCapped ? (
            <LockedAddMember {...tourAttr('membersAddBtn')} className="flex items-center gap-1.5 px-2.5 xs:px-3 md:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg">
              <Lock className="w-3.5 h-3.5 xs:w-4 xs:h-4" />
              <span className="hidden xs:inline">Add Member</span>
              <span className="xs:hidden">Add</span>
            </LockedAddMember>
          ) : (
          <Link href="/owner/members/new" {...tourAttr('membersAddBtn')} className="flex items-center gap-1.5 px-2.5 xs:px-3 md:px-4 py-2 bg-gradient-to-r from-brand-500 to-brand-600 text-white text-xs sm:text-sm font-semibold rounded-lg shadow-sm hover:from-brand-600 hover:to-brand-700 transition-all">
            <Plus className="w-3.5 h-3.5 xs:w-4 xs:h-4" />
            <span className="hidden xs:inline">Add Member</span>
            <span className="xs:hidden">Add</span>
          </Link>
          )}
        </div>
      </div>

      {/* Stats Cards */}
      <div {...tourAttr('membersStats')} className="grid grid-cols-2 lg:grid-cols-4 gap-2 xs:gap-3">
        {/*
          These four cards used raw hex — `border-[#3B82F6]`, `text-[#475569]` and an inline
          `style={{ backgroundColor: '#EFF6FF' }}` — every one of which is a literal Tailwind
          palette value written the long way. Arbitrary values and inline styles are invisible
          to the theme: they cannot be redefined, so these were the only cards in the app that
          would have stayed pale blue, green, red and orange on a dark page. Swapped to the
          equivalent named utilities, which theme with everything else.
        */}

        {/* Total Members */}
        {/* dark:border-*-200 on each card below: step 500 is literal by design (it is the
            saturated button fill), so without the override these outlines stay neon against a
            near-black card. The themed 200 is a dark hairline instead. */}
        <div className="card p-3 xs:p-3.5 flex items-center gap-2 xs:gap-3 hover:shadow-md transition-all border border-brand-500 dark:border-brand-200 bg-brand-50">
          <div className="w-8 h-8 xs:w-9 xs:h-9 bg-brand-100 rounded-xl flex items-center justify-center flex-shrink-0">
            <Users className="w-3.5 h-3.5 xs:w-4 xs:h-4 text-brand-500" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] xs:text-xs text-slate-600 font-semibold leading-tight">Total Members</p>
            <p className="text-base xs:text-lg font-bold text-brand-600">
              {membersList.length} <span className="text-xs font-normal text-slate-400">/ {total}</span>
            </p>
          </div>
        </div>

        {/* Active Members */}
        <div className="card p-3 xs:p-3.5 flex items-center gap-2 xs:gap-3 hover:shadow-md transition-all border border-green-500 dark:border-green-200 bg-green-50">
          <div className="w-8 h-8 xs:w-9 xs:h-9 bg-green-100 rounded-xl flex items-center justify-center flex-shrink-0">
            <Check className="w-3.5 h-3.5 xs:w-4 xs:h-4 text-green-600" />
          </div>
          <div>
            <p className="text-[10px] xs:text-xs text-slate-600 font-semibold">Active</p>
            <p className="text-base xs:text-lg font-bold text-green-700">{counts.active}</p>
          </div>
        </div>

        {/* Expired Members */}
        <div className="card p-3 xs:p-3.5 flex items-center gap-2 xs:gap-3 hover:shadow-md transition-all border border-red-500 dark:border-red-200 bg-red-50">
          <div className="w-8 h-8 xs:w-9 xs:h-9 bg-red-100 rounded-xl flex items-center justify-center flex-shrink-0">
            <X className="w-3.5 h-3.5 xs:w-4 xs:h-4 text-red-600" />
          </div>
          <div>
            <p className="text-[10px] xs:text-xs text-slate-600 font-semibold">Expired</p>
            <p className="text-base xs:text-lg font-bold text-red-700">{counts.expired}</p>
          </div>
        </div>

        {/* Overdue Dues */}
        <div className="card p-3 xs:p-3.5 flex items-center gap-2 xs:gap-3 hover:shadow-md transition-all border border-orange-500 dark:border-orange-200 bg-orange-50">
          <div className="w-8 h-8 xs:w-9 xs:h-9 bg-orange-100 rounded-xl flex items-center justify-center flex-shrink-0">
            <AlertCircle className="w-3.5 h-3.5 xs:w-4 xs:h-4 text-orange-600" />
          </div>
          <div>
            <p className="text-[10px] xs:text-xs text-slate-600 font-semibold">Overdue Dues</p>
            <p className="text-base xs:text-lg font-bold text-orange-700">{counts.overdue}</p>
          </div>
        </div>
      </div>

      {/* Search */}
      <div {...tourAttr('membersSearch')} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input type="search" placeholder="Search by name or phone..."
            value={search} onChange={(e) => setSearch(e.target.value)}
            className="input-field pl-9"
          />
        </div>
        <div className="relative sm:w-40">
          <Hash className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input type="search" placeholder="GF0001"
            value={idSearch} onChange={(e) => setIdSearch(e.target.value)}
            className="input-field pl-9"
          />
        </div>
      </div>

      {/* Duplicate ID warning */}
      {duplicateIds.size > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-3">
          <span className="text-red-500 text-lg">⚠️</span>
          <div className="flex-1">
            <p className="text-sm font-bold text-red-700">Duplicate Member IDs detected</p>
            <p className="text-xs text-red-600 mt-0.5">
              IDs {Array.from(duplicateIds).map(id => formatMemberId(id)).join(', ')} are assigned to multiple members.
            </p>
          </div>
          <button
            onClick={fixDuplicates}
            disabled={fixing}
            className="text-xs font-semibold text-white bg-red-500 hover:bg-red-600 px-3 py-1.5 rounded-lg whitespace-nowrap transition-all disabled:opacity-60"
          >
            {fixing ? 'Fixing...' : 'Auto-Fix IDs'}
          </button>
        </div>
      )}

      {/* Filter tabs */}
      <div {...tourAttr('membersFilterTabs')} className="flex gap-2 overflow-x-auto no-scrollbar">
        {filterConfig.map(({ key, label, activeClass }) => (
          <button key={key} onClick={() => setFilter(key)}
            className={cn('flex-shrink-0 px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all',
              filter === key ? activeClass : 'bg-surface border border-slate-200 text-slate-500')}
          >
            {label} <span className="opacity-60">({counts[key]})</span>
          </button>
        ))}
      </div>

      {/* Mobile: Cards */}
      <div className="md:hidden space-y-2">
        {filtered.length === 0 ? (
          <div className="card p-10 text-center">
            <p className="text-slate-400 text-sm">No members found</p>
            {memberCapped ? (
              <LockedAddMember className="mt-1 inline-flex items-center gap-1 text-sm font-semibold bg-transparent">
                <Lock className="w-3.5 h-3.5" /> Add first member
              </LockedAddMember>
            ) : (
              <Link href="/owner/members/new" className="text-brand-600 text-sm font-semibold mt-1 inline-block">+ Add first member</Link>
            )}
          </div>
        ) : filtered.map((member) => {
          const { label, cls } = statusConfig[member.status]
          return (
            <div key={member.id} className="card p-3.5 flex items-center gap-3">
              <div className={`w-10 h-10 ${avatarColors[member.status]} rounded-xl flex items-center justify-center text-xs font-bold text-white flex-shrink-0`}>
                {member.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className={cn(
                    'text-[10px] font-mono',
                    duplicateIds.has(member.member_number) ? 'text-red-500 font-bold' : 'text-slate-400'
                  )}>
                    {formatMemberId(member.member_number)}{duplicateIds.has(member.member_number) && ' ⚠'}
                  </span>
                  <p className="font-bold text-slate-900 text-sm truncate">{member.name}</p>
                  <span className={cn('text-[10px] px-2 py-0.5 rounded-full font-bold border flex-shrink-0', cls)}>{label}</span>
                </div>
                <p className="text-xs text-slate-400">{member.phone}</p>
                {member.latest_membership && (
                  <p className="text-xs text-slate-400 mt-0.5">
                    Expires {formatDate(member.latest_membership.end_date)}
                    {' · '}{member.days_remaining >= 0 ? `${member.days_remaining}d left` : `${Math.abs(member.days_remaining)}d ago`}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {member.latest_membership && member.status !== 'active' && (
                  isValidPhone(member.phone) ? (
                    <a href={buildWhatsAppLink(member.phone, member.name, member.latest_membership.end_date)}
                      target="_blank" rel="noopener noreferrer"
                      onClick={() => {
                        try {
                          const saved = localStorage.getItem(`gymflow_getting_started_${gymId}`)
                          const parsed = new Set(saved ? JSON.parse(saved) : [])
                          if (!parsed.has('send_reminder')) {
                            parsed.add('send_reminder')
                            localStorage.setItem(`gymflow_getting_started_${gymId}`, JSON.stringify([...parsed]))
                            window.dispatchEvent(new Event('storage'))
                          }
                        } catch {}
                      }}
                      className="w-8 h-8 bg-emerald-500 text-white rounded-lg flex items-center justify-center"
                      title="Send WhatsApp reminder"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </a>
                  ) : (
                    <div className="w-8 h-8 bg-slate-200 text-slate-400 rounded-lg flex items-center justify-center cursor-not-allowed"
                      title="Invalid phone number — cannot send WhatsApp message">
                      <MessageCircle className="w-4 h-4" />
                    </div>
                  )
                )}
                <Link href={`/owner/members/${member.id}`} className="w-8 h-8 bg-slate-100 text-slate-500 rounded-lg flex items-center justify-center">
                  <ChevronRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          )
        })}
      </div>

      {/* Desktop: Table */}
      <div className="hidden md:block card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50">
              <th className="text-left px-4 xl:px-5 py-3 text-xs font-bold text-slate-400 uppercase tracking-wide">#</th>
              <th className="text-left px-4 xl:px-5 py-3 text-xs font-bold text-slate-400 uppercase tracking-wide">Member</th>
              <th className="text-left px-4 xl:px-5 py-3 text-xs font-bold text-slate-400 uppercase tracking-wide hidden lg:table-cell">Phone</th>
              <th className="text-left px-4 xl:px-5 py-3 text-xs font-bold text-slate-400 uppercase tracking-wide hidden xl:table-cell">Plan</th>
              <th className="text-left px-4 xl:px-5 py-3 text-xs font-bold text-slate-400 uppercase tracking-wide">Expires</th>
              <th className="text-left px-4 xl:px-5 py-3 text-xs font-bold text-slate-400 uppercase tracking-wide">Status</th>
              <th className="px-4 xl:px-5 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                  No members found.{' '}
                  {memberCapped ? (
                    <LockedAddMember className="inline-flex items-center gap-1 font-semibold bg-transparent">
                      <Lock className="w-3.5 h-3.5" /> Add first member
                    </LockedAddMember>
                  ) : (
                    <Link href="/owner/members/new" className="text-brand-600 font-semibold hover:underline">Add first member</Link>
                  )}
                </td>
              </tr>
            ) : filtered.map((member) => {
              const { label, cls } = statusConfig[member.status]
              return (
                <tr key={member.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-4 xl:px-5 py-3.5">
                    <span className={cn(
                      'font-mono text-xs',
                      duplicateIds.has(member.member_number) ? 'text-red-500 font-bold' : 'text-slate-400'
                    )}>
                      {formatMemberId(member.member_number)}
                      {duplicateIds.has(member.member_number) && <span className="ml-1">⚠</span>}
                    </span>
                  </td>
                  <td className="px-4 xl:px-5 py-3.5">
                    <div className="flex items-center gap-2 xl:gap-3">
                      <div className={`w-7 h-7 xl:w-8 xl:h-8 ${avatarColors[member.status]} rounded-lg flex items-center justify-center text-xs font-bold text-white flex-shrink-0`}>
                        {member.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                      </div>
                      <span className="font-semibold text-slate-900 truncate max-w-[120px] xl:max-w-none">{member.name}</span>
                    </div>
                  </td>
                  <td className="px-4 xl:px-5 py-3.5 text-slate-500 hidden lg:table-cell">{member.phone}</td>
                  <td className="px-4 xl:px-5 py-3.5 text-slate-500 hidden xl:table-cell">
                    {member.latest_membership ? (
                      <div className="flex flex-col">
                        <span className="capitalize text-slate-900 font-medium">{member.latest_membership.plan}</span>
                        <span className="text-xs text-slate-400">
                          {member.latest_membership.category === 'both' || !member.latest_membership.category 
                            ? 'Strength + Cardio' 
                            : member.latest_membership.category.charAt(0).toUpperCase() + member.latest_membership.category.slice(1)}
                        </span>
                      </div>
                    ) : '—'}
                  </td>
                  <td className="px-4 xl:px-5 py-3.5 text-slate-500">
                    {member.latest_membership ? (
                      <span>{formatDate(member.latest_membership.end_date)}
                        <span className="ml-1.5 text-xs text-slate-400 hidden lg:inline">
                          ({member.days_remaining >= 0 ? `${member.days_remaining}d left` : `${Math.abs(member.days_remaining)}d ago`})
                        </span>
                      </span>
                    ) : '—'}
                  </td>
                  <td className="px-4 xl:px-5 py-3.5">
                    <span className={cn('text-xs px-2.5 py-1 rounded-full font-semibold border', cls)}>{label}</span>
                  </td>
                  <td className="px-4 xl:px-5 py-3.5">
                    <div className="flex items-center gap-2 justify-end">
                      {member.latest_membership && member.status !== 'active' && (
                        isValidPhone(member.phone) ? (
                          <a href={buildWhatsAppLink(member.phone, member.name, member.latest_membership.end_date)}
                            target="_blank" rel="noopener noreferrer"
                            onClick={() => {
                              try {
                                const saved = localStorage.getItem(`gymflow_getting_started_${gymId}`)
                                const parsed = new Set(saved ? JSON.parse(saved) : [])
                                if (!parsed.has('send_reminder')) {
                                  parsed.add('send_reminder')
                                  localStorage.setItem(`gymflow_getting_started_${gymId}`, JSON.stringify([...parsed]))
                                  window.dispatchEvent(new Event('storage'))
                                }
                              } catch {}
                            }}
                            className="flex items-center gap-1.5 bg-emerald-500 text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-emerald-600 transition-colors"
                            title="Send WhatsApp reminder"
                          >
                            <MessageCircle className="w-3.5 h-3.5" /><span className="hidden xl:inline">Remind</span>
                          </a>
                        ) : (
                          <div className="flex items-center gap-1.5 bg-slate-200 text-slate-400 text-xs font-semibold px-2.5 py-1.5 rounded-lg cursor-not-allowed"
                            title="Invalid phone number — cannot send WhatsApp message">
                            <MessageCircle className="w-3.5 h-3.5" /><span className="hidden xl:inline">Remind</span>
                          </div>
                        )
                      )}
                      <Link href={`/owner/members/${member.id}`} className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors">
                        <ChevronRight className="w-4 h-4" />
                      </Link>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
          </table>
        </div>
      </div>

      {/* Load More Button */}
      {hasMore && (
        <div className="flex items-center justify-center gap-3 mt-4">
          <span className="text-xs text-slate-400">{membersList.length} of {total}</span>
          <button
            onClick={loadMore}
            disabled={loadingMore}
            className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-surface-card border border-surface-border rounded-lg hover:bg-surface-secondary disabled:opacity-50 transition-colors"
          >
            {loadingMore ? 'Loading...' : 'Load more'}
          </button>
        </div>
      )}

      {/* Advanced Filter Modal */}
      {showAdvFilterModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          {/* Backdrop */}
          <div className="modal-fade fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowAdvFilterModal(false)} />
          
          {/* Modal Container */}
          <div className="modal-card flex min-h-full items-center justify-center p-4">
            <div className="relative w-full max-w-3xl bg-surface rounded-2xl shadow-2xl overflow-hidden animate-pop-in">
              {/* Header */}
              <div className="bg-gradient-to-r from-brand-600 to-brand-700 p-6 text-white relative">
                <button
                  onClick={() => setShowAdvFilterModal(false)}
                  className="absolute top-4 right-4 p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-full transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center">
                    <Filter className="w-6 h-6 text-white" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold">Advanced Member Filters</h2>
                    <p className="text-white/80 text-sm">Filter by status, plan, payment, gender, age & more</p>
                  </div>
                </div>
              </div>
              
              {/* Content */}
              <div className="p-6 space-y-6">
                {/* Quick Filters */}
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <Zap className="w-4 h-4 text-violet-600" />
                    <h3 className="text-sm font-bold text-slate-700">Quick Filters</h3>
                    <span className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">One-click</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <button
                      onClick={() => setAdvFilters({...advFilters, quick: advFilters.quick === 'active_expiring' ? null : 'active_expiring'})}
                      className={cn('flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold transition-all',
                        advFilters.quick === 'active_expiring' ? 'bg-emerald-500 text-white' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100')}
                    >
                      <Check className="w-4 h-4" /> Active + Expiring Soon
                    </button>
                    <button
                      onClick={() => setAdvFilters({...advFilters, quick: advFilters.quick === 'unpaid' ? null : 'unpaid'})}
                      className={cn('flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold transition-all',
                        advFilters.quick === 'unpaid' ? 'bg-blue-500 text-white' : 'bg-blue-50 text-blue-700 hover:bg-blue-100')}
                    >
                      <CreditCard className="w-4 h-4" /> Unpaid + Overdue
                    </button>
                    <button
                      onClick={() => setAdvFilters({...advFilters, quick: advFilters.quick === 'new' ? null : 'new'})}
                      className={cn('flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold transition-all',
                        advFilters.quick === 'new' ? 'bg-pink-500 text-white' : 'bg-pink-50 text-pink-700 hover:bg-pink-100')}
                    >
                      <Calendar className="w-4 h-4" /> New this Month
                    </button>
                  </div>
                </div>
                
                {/* Grid Filters */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Status */}
                  <div>
                    <label className="text-sm font-bold text-slate-700 flex items-center gap-2 mb-1.5">
                      <Users className="w-4 h-4 text-slate-400" /> Member Status
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {['active', 'expiring', 'expired'].map(s => (
                        <button
                          key={s}
                          onClick={() => {
                            const current = advFilters.status;
                            const next = current.includes(s) ? current.filter(x => x !== s) : [...current, s];
                            setAdvFilters({...advFilters, status: next});
                          }}
                          className={cn('text-xs font-semibold px-3 py-1.5 rounded-full transition-all',
                            advFilters.status.includes(s) ? 'bg-brand-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}
                        >
                          {s.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                  
                  {/* Plan */}
                  <div>
                    <label className="text-sm font-bold text-slate-700 flex items-center gap-2 mb-1.5">
                      <Target className="w-4 h-4 text-slate-400" /> Membership Plan
                    </label>
                    <select
                      value={advFilters.plan}
                      onChange={e => setAdvFilters({...advFilters, plan: e.target.value})}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    >
                      <option value="all">All Plans</option>
                      {uniquePlans.map(plan => (
                        <option key={plan} value={plan}>{plan}</option>
                      ))}
                    </select>
                  </div>

                  {/* Payment Status */}
                  <div>
                    <label className="text-sm font-bold text-slate-700 flex items-center gap-2 mb-1.5">
                      <CreditCard className="w-4 h-4 text-slate-400" /> Payment Status
                    </label>
                    <select
                      value={advFilters.paymentStatus}
                      onChange={e => setAdvFilters({...advFilters, paymentStatus: e.target.value})}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    >
                      <option value="all">All</option>
                      <option value="fully">Fully Paid</option>
                      <option value="partial">Partial Payment</option>
                      <option value="unpaid">Unpaid</option>
                    </select>
                  </div>
                  
                  {/* Gender */}
                  <div>
                    <label className="text-sm font-bold text-slate-700 flex items-center gap-2 mb-1.5">
                      <Users className="w-4 h-4 text-slate-400" /> Gender
                    </label>
                    <select
                      value={advFilters.gender}
                      onChange={e => setAdvFilters({...advFilters, gender: e.target.value})}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    >
                      <option value="all">All</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </select>
                  </div>

                  {/* Age Range */}
                  <div>
                    <label className="text-sm font-bold text-slate-700 flex items-center gap-2 mb-1.5">
                      <Hash className="w-4 h-4 text-slate-400" /> Age Range
                    </label>
                    <select
                      value={advFilters.ageRange}
                      onChange={e => setAdvFilters({...advFilters, ageRange: e.target.value})}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    >
                      <option value="all">All</option>
                      <option value="under18">Under 18</option>
                      <option value="18-30">18 - 30</option>
                      <option value="31-50">31 - 50</option>
                      <option value="above50">Above 50</option>
                    </select>
                  </div>
                  
                  {/* Joined */}
                  <div>
                    <label className="text-sm font-bold text-slate-700 flex items-center gap-2 mb-1.5">
                      <Calendar className="w-4 h-4 text-slate-400" /> Joined
                    </label>
                    <select
                      value={advFilters.joined}
                      onChange={e => setAdvFilters({...advFilters, joined: e.target.value})}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                    >
                      <option value="all">All</option>
                      <option value="today">Today</option>
                      <option value="this-month">This Month</option>
                      <option value="last-3-months">Last 3 Months</option>
                      <option value="last-6-months">Last 6 Months</option>
                    </select>
                  </div>
                </div>
              </div>
              
              {/* Footer */}
              <div className="bg-slate-50 px-6 py-4 flex items-center justify-between border-t border-slate-100">
                <button
                  onClick={() => setAdvFilters({ quick: null, status: [], plan: 'all', paymentStatus: 'all', gender: 'all', joined: 'all', ageRange: 'all' })}
                  className="text-sm text-slate-500 hover:text-slate-700 font-semibold flex items-center gap-1"
                >
                  <X className="w-4 h-4" /> Clear All
                </button>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowAdvFilterModal(false)}
                    className="px-4 py-2 border border-slate-200 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => setShowAdvFilterModal(false)}
                    className="px-4 py-2 bg-brand-500 text-white rounded-lg text-sm font-semibold hover:bg-brand-700 transition-all shadow-md shadow-brand-100"
                  >
                    Apply Filters
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Export Modal */}
      {showExportModal && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-surface rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-pop-in">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-800">Export Members</h3>
              <button onClick={() => setShowExportModal(false)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5"/></button>
            </div>
            <div className="p-5 space-y-5">
              <p className="text-sm text-slate-500">Choose a custom joined date range or member status. Leave blank to export all {filtered.length} currently filtered members.</p>
              
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5 block">Member Status</label>
                <select 
                  value={exportStatus} 
                  onChange={e => setExportStatus(e.target.value as FilterType | 'all')}
                  className="input-field w-full bg-slate-50"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active Only</option>
                  <option value="expiring">Expiring Soon</option>
                  <option value="expired">Expired Only</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5 block">Joined From Date</label>
                  <input type="date" value={exportFrom} onChange={e => setExportFrom(e.target.value)} className="input-field w-full bg-slate-50" />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5 block">Joined To Date</label>
                  <input type="date" value={exportTo} onChange={e => setExportTo(e.target.value)} className="input-field w-full bg-slate-50" />
                </div>
              </div>
            </div>
            <div className="p-5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button onClick={() => setShowExportModal(false)} disabled={exporting} className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-50">Cancel</button>
              <button onClick={exportExcel} disabled={exporting} className="px-4 py-2 text-sm font-semibold text-white bg-brand-500 hover:bg-brand-700 rounded-lg transition-colors flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"><Download className="w-4 h-4"/> {exporting ? 'Generating...' : 'Download Excel'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}