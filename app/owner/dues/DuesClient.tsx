'use client'

import { useState, useMemo, useRef, useEffect } from 'react'
import { MessageCircle, Check, IndianRupee, AlertCircle } from 'lucide-react'
import { formatCurrency, todayIST } from '@/lib/utils'
import toast from 'react-hot-toast'
import { useGymRealtime } from '@/lib/hooks/useGymRealtime'
import { tourAttr } from '@/lib/tours/anchors'
import { GymFlowAPIError } from '@/lib/api/client'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { optimisticErrorMessage } from '@/lib/optimistic/errors'
import { claimMoneyKey, planCollection, postMoney, setBalance, sumPending, type MoneySlots } from '@/lib/optimistic/money'
import { clampPage, Pager } from '@/components/ui/Pager'

interface DueMember {
  id: string
  name: string
  phone: string
  member_number: number
  pending_amount: number
}

interface Props {
  members: DueMember[]
  gymId: string
}

// Outside the component: a retry after a dropped connection must reuse its key even if the page was left and reopened.
const idemSlots: MoneySlots = new Map()

const PAGE_SIZE = 50

function matchesSearch(m: DueMember, search: string) {
  if (!search) return true
  const query = search.toLowerCase()
  return m.name.toLowerCase().includes(query) ||
    m.phone.includes(query) ||
    String(m.member_number).includes(query)
}

export function DuesClient({ members: serverMembers, gymId }: Props) {
  // Scoped so a payment still saving stays applied (and locked) if the owner leaves and comes back.
  const { value: members, mutate, isPending, anyPending } = useOptimistic(serverMembers, 'dues')
  const totalDues = sumPending(members)
  const [paying, setPaying] = useState<string | null>(null)

  // Auto-refresh when due payments are recorded or members' pending amounts change.
  useGymRealtime(gymId, ['members', 'due_payments'])
  const [payAmount, setPayAmount] = useState('')
  const [payMode, setPayMode] = useState<string>('cash')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [formError, setFormError] = useState<string | null>(null)
  // Read by a rollback that happens after later renders.
  const openRef = useRef({ paying, searchQuery, mounted: false })
  openRef.current.paying = paying
  openRef.current.searchQuery = searchQuery
  useEffect(() => {
    openRef.current.mounted = true
    return () => { openRef.current.mounted = false }
  }, [])

  const filteredMembers = useMemo(() => members.filter(m => matchesSearch(m, searchQuery)), [members, searchQuery])
  // The page follows the open form, so a reopened payment or a re-sorted list cannot leave it out of sight.
  const openIndex = paying === null ? -1 : filteredMembers.findIndex(m => m.id === paying)
  const currentPage = openIndex >= 0 ? Math.floor(openIndex / PAGE_SIZE) + 1 : clampPage(page, filteredMembers.length, PAGE_SIZE)
  const pageMembers = filteredMembers.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  function search(query: string) {
    setSearchQuery(query)
    setPage(1)
    // A new search starts at page 1: close a form that would pull the list to a later page.
    if (paying !== null && members.filter(m => matchesSearch(m, query)).findIndex(m => m.id === paying) >= PAGE_SIZE) setPaying(null)
  }

  // An unsaved form is not carried to another page. A payment being saved has no form and is not affected.
  function turnPage(next: number) {
    setPaying(null)
    setPage(next)
  }

  function buildDueWhatsApp(phone: string, name: string, amount: number) {
    const msg = encodeURIComponent(
      `Hi ${name}! 🏋️ You have a pending due of ₹${amount.toLocaleString('en-IN')} at our gym. Please clear it at your earliest convenience. Thank you!`
    )
    const clean = phone.replace(/\D/g, '')
    const num = clean.startsWith('91') ? clean : `91${clean}`
    return `https://wa.me/${num}?text=${msg}`
  }

  function handleCollect(member: DueMember) {
    const entered = Number(payAmount)
    // Say why nothing happened; and never round 99.5 down to 99 without telling the owner.
    if (!Number.isInteger(entered) || entered <= 0) {
      setFormError('Enter a whole amount in rupees, 1 or more.')
      return
    }
    const plan = planCollection(member.pending_amount, entered)
    if (!plan || isPending(member.id)) return
    const enteredAmount = payAmount
    const mode = payMode
    const payload = { member_id: member.id, amount: plan.collect, payment_mode: mode }
    // Keyed on what was typed, not the capped amount sent: if the first try was saved and only its response was
    // lost, the refreshed balance can lower the cap, and a new key would record the same cash twice.
    const typed = { ...payload, amount: entered }
    const claim = claimMoneyKey(idemSlots, member.id, typed, plan.newPending)

    setPage(currentPage)
    setPaying(null)
    setPayAmount('')
    setPayMode('cash')
    setFormError(null)

    void mutate({
      key: member.id,
      apply: list => setBalance(list, member.id, claim.newPending),
      commit: () => postMoney<{ collected: number; new_pending: number }>('/api/dues/collect', payload, claim.slot, typed),
      onSuccess: ({ data, again }) => {
        toast.success(data
          ? `Payment recorded: ${formatCurrency(data.collected)} from ${member.name}`
          : again
            ? `This payment from ${member.name} was already recorded. If this is another one, collect it again.`
            : `Payment recorded: ${formatCurrency(plan.collect)} from ${member.name}`)
        // If dues are fully cleared, stop any active due-reminder cycle.
        if ((data?.new_pending ?? claim.newPending) === 0 && member.phone?.replace(/\D/g, '').length >= 10) {
          fetch('/api/whatsapp/automation/due-cleared', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            body: JSON.stringify({
              memberId: member.id,
              dueDate:  todayIST(),
            }),
          }).catch(() => {})
        }
      },
      onRollback: err => {
        const message = optimisticErrorMessage(err)
        const open = openRef.current
        // Reopen with the input intact, unless the owner has moved on or the row cannot show it.
        if (open.mounted && open.paying === null && matchesSearch(member, open.searchQuery)
          && !(err instanceof GymFlowAPIError && err.code === 'NOTHING_DUE')) {
          setPaying(member.id)
          setPayAmount(enteredAmount)
          setPayMode(mode)
          setFormError(message)
        } else {
          toast.error(`${member.name}: ${message}`)
        }
        return true
      },
    })
  }

  return (
    <div className="space-y-4 md:space-y-5 w-full">
      {/* Header */}
      <div className="flex flex-col xs:flex-row xs:flex-wrap xs:items-center justify-between gap-3">
        <div className="flex items-center justify-between w-full xs:w-auto">
          <h1 className="text-lg sm:text-xl md:text-2xl font-bold text-slate-900">Fee Dues</h1>
          <div className="card px-3 xs:px-4 py-2 xs:py-2.5 flex items-center gap-2 xs:hidden">
            <AlertCircle className="w-4 h-4 text-red-500" />
            <div>
              <p className="text-xs text-slate-400">Total Pending</p>
              <p className="text-sm xs:text-base font-bold text-red-600" aria-busy={anyPending}>{formatCurrency(totalDues)}</p>
              {anyPending && <p className="text-[10px] text-slate-400" role="status">Saving...</p>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 xs:gap-3 w-full sm:w-auto">
          <input
            type="search"
            placeholder="Search name or phone..."
            value={searchQuery}
            onChange={(e) => search(e.target.value)}
            {...tourAttr('duesSearch')}
            className="input-field w-full xs:flex-1 xs:min-w-0 sm:flex-none sm:w-64"
          />
          <div {...tourAttr('duesTotal')} className="card px-3 xs:px-4 py-2 xs:py-2.5 hidden xs:flex items-center gap-2 flex-shrink-0">
            <AlertCircle className="w-4 h-4 text-red-500" />
            <div>
              <p className="text-xs text-slate-400">Total Pending</p>
              <p className="text-sm xs:text-base font-bold text-red-600" aria-busy={anyPending}>{formatCurrency(totalDues)}</p>
              {anyPending && <p className="text-[10px] text-slate-400" role="status">Saving...</p>}
            </div>
          </div>
        </div>
      </div>

      {members.length === 0 ? (
        <div className="card p-12 text-center">
          <p className="text-3xl mb-2">🎉</p>
          <p className="text-slate-500 font-medium">No pending dues!</p>
          <p className="text-slate-400 text-sm mt-1">All members are up to date</p>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="space-y-3">
            {pageMembers.map(member => (
              <div key={member.id} aria-busy={isPending(member.id)} className="card p-4 hover:shadow-md transition-shadow">
                <div className="flex items-center gap-3">
                  <div className="hidden xs:flex w-10 h-10 bg-red-50 rounded-xl items-center justify-center flex-shrink-0">
                    <span className="text-red-600 font-bold text-sm">
                      {member.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <p className="font-bold text-slate-900 text-sm">{member.name}</p>
                      <span className="text-xs text-slate-400">#{member.member_number}</span>
                    </div>
                    <p className="text-xs text-slate-400">{member.phone}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-bold text-red-600">{formatCurrency(member.pending_amount)}</p>
                    <p className="text-xs text-slate-400">{isPending(member.id) ? 'Saving...' : 'pending'}</p>
                  </div>
                  <div className="flex items-center gap-1.5 ml-2">
                    {/* No reminder while saving: it would quote a balance the server has not confirmed. */}
                    <a href={isPending(member.id) ? undefined : buildDueWhatsApp(member.phone, member.name, member.pending_amount)}
                      aria-disabled={isPending(member.id)}
                      target="_blank" rel="noopener noreferrer"
                      className="w-8 h-8 bg-emerald-500 text-white rounded-lg flex items-center justify-center hover:bg-emerald-600 transition-colors aria-disabled:opacity-60"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </a>
                    <button
                      onClick={() => { setPage(currentPage); setPaying(paying === member.id ? null : member.id); setPayAmount(String(member.pending_amount)); setFormError(null) }}
                      disabled={isPending(member.id)}
                      className="w-8 h-8 bg-brand-500 text-white rounded-lg flex items-center justify-center hover:bg-brand-600 transition-colors disabled:opacity-60"
                    >
                      <IndianRupee className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Inline collect form */}
                {paying === member.id && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 pl-0 xs:pl-13">
                    <input
                      type="number"
                      value={payAmount}
                      onChange={e => setPayAmount(e.target.value)}
                      className="input-field w-32 xs:w-36"
                      placeholder="Amount collected"
                      min="1"
                      max={member.pending_amount}
                      autoFocus
                    />
                    <select
                      value={payMode}
                      onChange={e => setPayMode(e.target.value)}
                      className="input-field w-24 xs:w-28 py-2"
                    >
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="card">Card</option>
                    </select>
                    <button
                      onClick={() => handleCollect(member)}
                      className="flex items-center gap-1.5 px-3 py-2 bg-emerald-500 text-white text-sm font-semibold rounded-lg hover:bg-emerald-600 transition-colors"
                    >
                      <Check className="w-4 h-4" /> Collect
                    </button>
                    <button onClick={() => { setPage(currentPage); setPaying(null) }} className="text-sm text-slate-400 hover:text-slate-600">Cancel</button>
                    {formError && <p role="alert" className="w-full text-sm text-red-600">{formError}</p>}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <Pager page={currentPage} pageSize={PAGE_SIZE} total={filteredMembers.length} onPage={turnPage} />
    </div>
  )
}
