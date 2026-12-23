'use client'

import { useState, useRef, useEffect, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { toast } from 'react-hot-toast'
import { ArrowLeft, MessageCircle, Plus, Trash2, Check, Calendar, CreditCard, Edit2, Sun, Moon } from 'lucide-react'
import { formatDate, formatIST, formatCurrency, calcEndDate, cn, isValidPhone, todayIST, getMemberStatus, getDaysRemaining } from '@/lib/utils'
import { renewalStartDate } from '@/lib/renewal/dates'
import type { Member, Membership, Attendance, Plan, PaymentMode } from '@/types'
import { formatMemberId } from '@/types'
import { WhatsAppTemplateModal } from '@/components/whatsapp/WhatsAppTemplateModal'
import type { TemplateId } from '@/lib/whatsapp/sender'
import { idempotencyKeyFor, isDuplicateResponse, outcomeKnown } from '@/lib/api/idempotency-client'
import { api, GymFlowAPIError } from '@/lib/api/client'
import { useOptimistic, useOptimisticMutate } from '@/lib/hooks/useOptimistic'
import { isTempId, tempId } from '@/lib/optimistic/core'
import { optimisticErrorMessage } from '@/lib/optimistic/errors'
import {
  addRenewal, MEMBERS_SCOPE, memberScope, once, removeMembers, renewDrafts, renewMemberRow, renewSlots,
  type MemberData, type MembersData,
} from '@/lib/optimistic/members'

interface Props {
  member: Member
  memberships: Membership[]
  attendance: Attendance[]
  gymName?: string
}

function renewStartFrom(memberships: Membership[]) {
  // Renewing while covered continues from the day after the latest end date, so no paid day is lost.
  return renewalStartDate(
    memberships.reduce<string | null>((max, m) => (max === null || m.end_date > max ? m.end_date : max), null),
    todayIST(),
  )
}

function emptyRenewForm(memberships: Membership[]) {
  return {
    plan: 'monthly' as Plan,
    custom_months: '',
    start_date: renewStartFrom(memberships),
    amount: '',
    payment_mode: 'cash' as PaymentMode,
  }
}

export function MemberDetailClient({ member: serverMember, memberships: serverMemberships, attendance, gymName }: Props) {
  const serverData = useMemo<MemberData>(
    () => ({ member: serverMember, memberships: serverMemberships }),
    [serverMember, serverMemberships],
  )
  const { value, mutate, isPending } = useOptimistic(serverData, memberScope(serverMember.id))
  const mutateList = useOptimisticMutate<MembersData>(MEMBERS_SCOPE)
  const { member, memberships } = value
  const busy = isPending(member.id)

  const [showRenewForm, setShowRenewForm] = useState(false)
  const [showWhatsApp, setShowWhatsApp] = useState(false)
  const [whatsAppTemplate, setWhatsAppTemplate] = useState<TemplateId>('_gymflow_welcome_member')
  const [renewForm, setRenewForm] = useState(() => emptyRenewForm(serverMemberships))
  const [error, setError] = useState('')
  // A failed renewal reopens the form; on a phone its message can be off screen.
  const errorRef = useRef<HTMLDivElement>(null)
  useEffect(() => { errorRef.current?.scrollIntoView({ block: 'nearest' }) }, [error, showRenewForm])
  const router = useRouter()
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const latestMembership = memberships[0] ?? null
  const status = latestMembership ? getMemberStatus(latestMembership.end_date) : 'expired'
  const daysRemaining = latestMembership ? getDaysRemaining(latestMembership.end_date) : -999

  const statusConfig = {
    active:   { label: 'Active',        className: 'bg-emerald-100 text-emerald-700', bar: 'from-emerald-400 to-emerald-600' },
    expiring: { label: 'Expiring Soon', className: 'bg-amber-100 text-amber-700',    bar: 'from-amber-400 to-amber-600' },
    expired:  { label: 'Expired',       className: 'bg-red-100 text-red-700',         bar: 'from-red-400 to-red-600' },
  }

  function toggleRenewForm() {
    // A renewal that failed after this page was left comes back with what was typed.
    const draft = renewDrafts.get(member.id)
    if (draft) {
      renewDrafts.delete(member.id)
      setRenewForm(draft.form as ReturnType<typeof emptyRenewForm>)
      setError(draft.error)
      setShowRenewForm(true)
      return
    }
    setShowRenewForm(!showRenewForm)
  }

  function handleRenew(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    const form = renewForm
    const amount = parseInt(form.amount, 10)
    if (!Number.isInteger(amount) || amount < 0) { setError('Enter a valid amount'); return }
    setError('')

    const memberId = member.id
    const name = member.name
    const phone = member.phone
    const previousEndDate = latestMembership?.end_date
    const end_date = calcEndDate(form.start_date, form.plan, form.plan === 'custom' ? parseInt(form.custom_months) || 1 : undefined)
    const payload = {
      member_id: memberId,
      plan: form.plan,
      start_date: form.start_date,
      end_date,
      amount,
      payment_mode: form.payment_mode,
    }
    const row: Membership = {
      ...payload,
      id: tempId(),
      gym_id: member.gym_id,
      admission_fee: 0,
      created_at: new Date().toISOString(),
    }
    const knownIds = memberships.map((m) => m.id)
    let slot = renewSlots.get(memberId)
    if (!slot) renewSlots.set(memberId, (slot = { current: null }))
    const idemSlot = slot

    const save = once(async (): Promise<string | undefined> => {
      const res = await fetch('/api/memberships', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'Idempotency-Key': idempotencyKeyFor(idemSlot, payload) },
        body: JSON.stringify(payload),
      })
      if (outcomeKnown(res.status)) idemSlot.current = null
      // 409 DUPLICATE_REQUEST: already saved, carry on as success.
      if (await isDuplicateResponse(res)) return undefined
      const result = await res.json().catch(() => null)
      if (!res.ok || !result) {
        throw new GymFlowAPIError(res.status, result?.error?.code ?? 'UNKNOWN', result?.error?.message ?? 'Failed to renew')
      }
      return result.data?.id
    })

    renewDrafts.delete(memberId)
    setShowRenewForm(false)
    mutate({
      key: memberId,
      apply: (d) => ({ ...d, memberships: addRenewal(d.memberships, row, knownIds) }),
      commit: save,
      confirm: (id) => (d) => ({
        ...d,
        memberships: id ? addRenewal(d.memberships, { ...row, id }, knownIds) : d.memberships,
      }),
      onSuccess: () => {
        // Auto-send renewal confirmation + cancel old expiry reminder cycles
        // (fire-and-forget — never blocks the save).
        if (isValidPhone(phone)) {
          fetch('/api/whatsapp/automation/renewal', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            body: JSON.stringify({
              memberId,
              plan:       payload.plan,
              validUntil: end_date,
              previousEndDate,
            }),
          }).catch(() => {}) // fire-and-forget
        }
        setRenewForm(emptyRenewForm([row, ...memberships]))
        toast.success(`Membership renewed for ${name}`)
      },
      onRollback: (err) => {
        const why = optimisticErrorMessage(err)
        const message = `The renewal for ${name} was not saved. ${why}`
        if (!mounted.current) {
          renewDrafts.set(memberId, { form, error: message })
          toast.error(`${message} Tap Renew on their page to retry.`)
          return true
        }
        setError(message)
        setShowRenewForm(true)
        return true
      },
    })
    mutateList({
      key: memberId,
      apply: (d) => renewMemberRow(d, memberId, row),
      commit: save,
      onRollback: () => true,
    })
  }

  function handleDelete() {
    if (busy) return
    if (!confirm(`Delete ${member.name}? This cannot be undone.`)) return
    const memberId = member.id
    const name = member.name
    mutateList({
      key: memberId,
      apply: (d) => removeMembers(d, [memberId]),
      commit: () => api.delete(`/api/members/${memberId}`),
      onSuccess: () => toast.success(`${name} deleted`),
      onRollback: (err) => {
        toast.error(`${name} was not deleted. ${optimisticErrorMessage(err)}`)
        return true
      },
    })
    router.push('/owner/members')
  }

  const initials = member.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()

  return (
    <div className="max-w-4xl mx-auto space-y-4 xs:space-y-5">
      <div className="flex flex-col xs:flex-row xs:flex-wrap xs:items-center justify-between gap-3">
        <div className="flex items-center gap-2 md:gap-3">
          <Link href="/owner/members" className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 transition-colors">
            <ArrowLeft className="w-4 h-4" />Members
          </Link>
          <span className="text-slate-300">/</span>
          <h1 className="text-lg xs:text-xl font-bold text-slate-900">Member Details</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/owner/members/${member.id}/edit`}
            className="flex items-center gap-2 text-sm text-brand-600 hover:text-brand-700 px-3 py-2 rounded-lg hover:bg-brand-50 transition-all font-semibold">
            <Edit2 className="w-4 h-4" />Edit
          </Link>
          <button onClick={handleDelete} disabled={busy} aria-busy={busy} className="flex items-center gap-2 text-sm text-red-500 hover:text-red-700 px-3 py-2 rounded-lg hover:bg-red-50 transition-all disabled:opacity-50">
            <Trash2 className="w-4 h-4" />Delete
          </button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className={`bg-gradient-to-br ${statusConfig[status].bar} p-4 xs:p-5`}>
          <div className="flex items-center gap-3 xs:gap-4">
            <div className="w-14 h-14 xs:w-16 xs:h-16 bg-white/25 rounded-2xl flex items-center justify-center shadow-sm flex-shrink-0">
              <span className="text-white font-bold text-lg xs:text-xl">{initials}</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-white font-bold text-lg xs:text-xl leading-tight truncate">{member.name}</p>
              <p className="text-white/80 text-sm mt-0.5">{member.phone}</p>
              <p className="text-white/60 text-xs mt-0.5">{formatMemberId(member.member_number)}</p>
              <span className={cn('inline-block mt-2 text-xs font-bold px-2.5 py-1 rounded-full', statusConfig[status].className)}>
                {statusConfig[status].label}
              </span>
            </div>
          </div>
        </div>

        <div className="p-3 xs:p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 xs:gap-3">
          {member.gender && <InfoTile label="Gender" value={member.gender.charAt(0).toUpperCase() + member.gender.slice(1)} />}
          {member.age && <InfoTile label="Age" value={`${member.age} yrs`} />}
          {member.date_of_birth && <InfoTile label="Birthday" value={formatDate(member.date_of_birth)} />}
          {member.area && <InfoTile label="Area" value={member.area} />}
          {member.legacy_member_id && <InfoTile label="Legacy ID" value={member.legacy_member_id} />}
          {latestMembership && (
            <>
              <InfoTile label="Plan" value={latestMembership.plan.charAt(0).toUpperCase() + latestMembership.plan.slice(1)} />
              <InfoTile label="Category" value={latestMembership.category === 'both' || !latestMembership.category ? 'Strength + Cardio' : latestMembership.category.charAt(0).toUpperCase() + latestMembership.category.slice(1)} />
              <InfoTile label="Start Date" value={formatDate(latestMembership.start_date)} />
              <InfoTile label="Expires" value={formatDate(latestMembership.end_date)} />
              <InfoTile
                label="Days"
                value={daysRemaining >= 0 ? `${daysRemaining} remaining` : `${Math.abs(daysRemaining)} overdue`}
                highlight={daysRemaining < 0}
              />
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {latestMembership && (
          isValidPhone(member.phone) ? (
            <button
              onClick={() => {
                // Welcome is only valid for brand-new members created inside
                // GymFlow — never for imported members. Fall back to renewed.
                const activeDefault: TemplateId = member.is_imported
                  ? 'membership_renewed'
                  : '_gymflow_welcome_member'
                const t: TemplateId =
                  status === 'expired'   ? 'membership_expired'          :
                  status === 'expiring'  ? 'membership_expiry_reminder'  : activeDefault
                setWhatsAppTemplate(t)
                setShowWhatsApp(true)
              }}
              disabled={busy}
              className="disabled:opacity-60 flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-emerald-600 text-white py-3.5 rounded-2xl font-semibold text-sm shadow-md shadow-emerald-200 active:scale-[0.98] transition-all"
            >
              <MessageCircle className="w-4 h-4" />WhatsApp
            </button>
          ) : (
            <div className="flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-400 py-3.5 rounded-2xl text-sm cursor-not-allowed">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4" />
                <span className="font-semibold">WhatsApp</span>
              </div>
              <span className="text-[10px] text-center px-2 leading-tight">Invalid phone number — cannot send message</span>
            </div>
          )
        )}
        <button onClick={toggleRenewForm} disabled={busy} aria-busy={busy}
          className="disabled:opacity-60 flex items-center justify-center gap-2 bg-gradient-to-r from-brand-500 to-brand-600 text-white py-3.5 rounded-2xl font-semibold text-sm shadow-md shadow-brand-200 active:scale-[0.98] transition-all"
        >
          <Plus className="w-4 h-4" />{busy ? 'Saving...' : 'Renew'}
        </button>
      </div>

      <WhatsAppTemplateModal
        open={showWhatsApp}
        onClose={() => setShowWhatsApp(false)}
        defaultTemplate={whatsAppTemplate}
        isImported={!!member.is_imported}
        memberId={member.id}
        context={{
          phone:         member.phone,
          memberName:    member.name,
          gymName:       gymName ?? '',
          plan:          latestMembership?.plan,
          startDate:     latestMembership?.start_date,
          validUntil:    latestMembership?.end_date,
          expiryDate:    latestMembership?.end_date,
          daysRemaining: daysRemaining >= 0 ? daysRemaining : 0,
          dueAmount:     member.pending_amount > 0 ? member.pending_amount : undefined,
          memberId:      formatMemberId(member.member_number),
        }}
      />

      {showRenewForm && (
        <div className="card p-4">
          <h3 className="font-bold text-slate-900 mb-4">Renew Membership</h3>
          {error && <div ref={errorRef} role="alert" className="mb-3 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">{error}</div>}
          <form onSubmit={handleRenew} className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Plan</label>
              <div className="grid grid-cols-4 gap-2">
                {(['monthly', 'quarterly', 'annual', 'custom'] as Plan[]).map((plan) => (
                  <button key={plan} type="button" onClick={() => setRenewForm(p => ({ ...p, plan }))}
                    className={`py-2.5 rounded-xl border-2 text-sm font-semibold transition-all text-center ${
                      renewForm.plan === plan ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 bg-surface text-slate-500'
                    }`}
                  >
                    {plan === 'monthly' ? '1M' : plan === 'quarterly' ? '3M' : plan === 'annual' ? '12M' : 'Custom'}
                  </button>
                ))}
              </div>
              {renewForm.plan === 'custom' && (
                <div className="mt-2 flex items-center gap-2">
                  <input type="number" min="1" max="24" value={renewForm.custom_months || ''}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '');
                      setRenewForm(p => ({ ...p, custom_months: val }));
                    }}
                    className="input-field w-28" placeholder="e.g. 2" required />
                  <span className="text-sm text-slate-500 font-medium">months</span>
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Start Date</label>
              <input type="date" value={renewForm.start_date} onChange={(e) => setRenewForm(p => ({ ...p, start_date: e.target.value }))} className="input-field" required />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Amount (₹)</label>
              <input type="number" value={renewForm.amount} onChange={(e) => setRenewForm(p => ({ ...p, amount: e.target.value }))} className="input-field" placeholder="1500" required />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Payment Mode</label>
              <div className="grid grid-cols-3 gap-2">
                {(['cash', 'upi', 'card'] as PaymentMode[]).map((mode) => (
                  <button key={mode} type="button" onClick={() => setRenewForm(p => ({ ...p, payment_mode: mode }))}
                    className={`py-2.5 rounded-xl border-2 text-sm font-semibold transition-all text-center ${
                      renewForm.payment_mode === mode ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 bg-surface text-slate-500'
                    }`}
                  >
                    {mode.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <button type="submit" disabled={busy} className="btn-primary">
              <Check className="w-4 h-4" /> Confirm Renewal
            </button>
          </form>
        </div>
      )}

      <div className="card">
        <div className="flex items-center gap-2 p-4 border-b border-slate-50">
          <div className="w-7 h-7 bg-brand-50 rounded-xl flex items-center justify-center">
            <CreditCard className="w-3.5 h-3.5 text-brand-600" />
          </div>
          <h3 className="font-bold text-slate-900">Payment History</h3>
        </div>
        {memberships.length === 0 ? (
          <p className="p-5 text-sm text-slate-400 text-center">No payments recorded</p>
        ) : (
          <div className="divide-y divide-slate-50">
            {memberships.map((m) => (
              <div key={m.id} className={cn('p-4 flex items-center justify-between', isTempId(m.id) && 'opacity-60')}>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-slate-900">{formatCurrency(m.amount + (m.admission_fee ?? 0))}</p>
                    {(m.admission_fee ?? 0) > 0 && (
                      <span className="text-xs text-slate-400">
                        (membership {formatCurrency(m.amount)}, admission {formatCurrency(m.admission_fee ?? 0)})
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">{m.payment_mode.toUpperCase()} · {formatDate(m.start_date)}{isTempId(m.id) && ' · Saving'}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-slate-700 capitalize">
                    {m.plan}
                    <span className="text-slate-400 font-normal ml-1">· {m.category === 'both' || !m.category ? 'Strength + Cardio' : m.category.charAt(0).toUpperCase() + m.category.slice(1)}</span>
                  </p>
                  <p className="text-xs text-slate-400">until {formatDate(m.end_date)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card mb-6">
        <div className="flex items-center gap-2 p-4 border-b border-slate-50">
          <div className="w-7 h-7 bg-emerald-50 rounded-xl flex items-center justify-center">
            <Calendar className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <h3 className="font-bold text-slate-900">Recent Attendance</h3>
        </div>
        {attendance.length === 0 ? (
          <p className="p-5 text-sm text-slate-400 text-center">No attendance recorded</p>
        ) : (
          <div className="divide-y divide-slate-50">
            {attendance.map((a) => (
              <div key={a.id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-2 h-2 bg-emerald-400 rounded-full" />
                  <span className="text-sm text-slate-700 font-bold">{formatDate(a.date)}</span>
                  {(a as any).session === 'evening' ? (
                    <span className="text-[10px] bg-slate-100 text-slate-500 font-bold uppercase px-2 py-0.5 rounded-full flex items-center gap-1"><Moon className="w-3 h-3" /> Evening</span>
                  ) : (
                    <span className="text-[10px] bg-amber-50 text-amber-600 font-bold uppercase px-2 py-0.5 rounded-full flex items-center gap-1"><Sun className="w-3 h-3" /> Morning</span>
                  )}
                </div>
                <div className="text-right flex flex-col items-end">
                  <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md">
                    In: {formatIST(a.created_at, 'hh:mm a')}
                  </span>
                  {a.check_out_time && (
                    <span className="text-xs font-medium text-slate-500 mt-1">
                      Out: {formatIST(a.check_out_time, 'hh:mm a')}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function InfoTile({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="bg-slate-50 rounded-xl p-3">
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">{label}</p>
      <p className={`text-sm font-bold ${highlight ? 'text-red-600' : 'text-slate-900'}`}>{value}</p>
    </div>
  )
}
