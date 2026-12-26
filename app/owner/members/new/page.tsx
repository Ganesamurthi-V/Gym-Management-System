'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Lock, Check, X, Edit2, User, Phone, MapPin, Calendar, CreditCard, Plus } from 'lucide-react'
import { calcEndDate, formatDate, formatCurrency, isValidPhone, parseRupees, WHOLE_RUPEES_MESSAGE } from '@/lib/utils'
import type { Plan, PaymentMode } from '@/types'
import { formatMemberId } from '@/types'
import { format } from 'date-fns'
import Link from 'next/link'
import { toast } from 'react-hot-toast'
import UPIPaymentModal from '@/components/upi/UPIPaymentModal'
import { isDuplicateResponse, postSettled, type IdempotencySlot } from '@/lib/api/idempotency-client'
import { useMemberCapped } from '@/components/layout/MemberCap'
import { MEMBER_CAP_MESSAGE } from '@/lib/subscription-utils'
import { useUnsavedChangesWarning } from '@/lib/hooks/useUnsavedChangesWarning'
import { hasUnsavedMemberInput, UNSAVED_MEMBER_MESSAGE } from '@/lib/owner/leave-guard'
import { api, GymFlowAPIError } from '@/lib/api/client'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { plainError } from '@/lib/optimistic/members'

type Step = 'personal' | 'membership' | 'preview'

interface MembershipPlan {
  planName: string
  category: 'strength' | 'cardio' | 'both'
  duration: 'monthly' | 'quarterly' | 'annual' | 'custom'
  price: number
  joiningFee: number
  customDurationMonths?: number
}

// The API and DB trigger enforce the cap; this just shows the owner why instead of a form that cannot save.
function MemberCapCard() {
  return (
    <div className="max-w-md mx-auto card p-6 text-center space-y-3">
      <div className="w-10 h-10 mx-auto rounded-full bg-slate-100 flex items-center justify-center">
        <Lock className="w-5 h-5 text-slate-500" />
      </div>
      <p className="text-sm font-medium text-slate-700">{MEMBER_CAP_MESSAGE}</p>
      <Link href="/owner/subscription" className="inline-block text-sm font-semibold text-brand-600 hover:underline">Upgrade the plan</Link>
    </div>
  )
}

export default function NewMemberPage() {
  const capped = useMemberCapped()
  const [capHit, setCapHit] = useState(false)
  // Once the member row exists, the cap must not replace the form: its membership is still to be saved.
  const [memberSaved, setMemberSaved] = useState(false)
  return !memberSaved && (capped || capHit)
    ? <MemberCapCard />
    : <NewMemberForm onCapHit={() => setCapHit(true)} onMemberSaved={() => setMemberSaved(true)} />
}

/** The member from an earlier attempt whose response was lost. */
async function findSavedMember(memberNumber: number, name: string, phone: string): Promise<{ id: string; number: number } | null> {
  const res = await api.get<{ data: { id: string; member_number: number; name: string; phone: string }[] }>('/api/members?limit=100')
  const found = res.data.find(m => m.member_number === memberNumber && m.name === name && m.phone === phone)
  return found ? { id: found.id, number: memberNumber } : null
}

function NewMemberForm({ onCapHit, onMemberSaved }: { onCapHit: () => void; onMemberSaved: () => void }) {
  const router = useRouter()

  const [step, setStep] = useState<Step>('personal')
  const [loading, setLoading] = useState(false)
  const memberSlot: IdempotencySlot = useRef(null)
  const idemSlot: IdempotencySlot = useRef(null)
  const [error, setError] = useState('')
  // On a phone the message sits above the tapped button, off screen.
  const errorRef = useRef<HTMLDivElement>(null)
  useEffect(() => { errorRef.current?.scrollIntoView({ block: 'nearest' }) }, [error])
  // Set once the member exists but their membership does not yet: a retry only redoes the membership.
  const [created, setCreated] = useState<{ id: string; number: number } | null>(null)
  const savingRef = useRef(false)
  // The details of a create whose outcome we never learned.
  const unsureRef = useRef<string | null>(null)
  const [planError, setPlanError] = useState('')
  const [nextMemberNumber, setNextMemberNumber] = useState<number | null>(null)
  const [numError, setNumError] = useState('')
  const [checkingNum, setCheckingNum] = useState(false)
  const [gymId, setGymId] = useState<string | null>(null)
  // Issue C fix: cache onboarding_data in state so handleSaveNewPlan never needs a gyms re-fetch.
  const [gymOnboardingData, setGymOnboardingData] = useState<Record<string, any>>({})
  const [gymPlans, setGymPlans] = useState<MembershipPlan[]>([])
  const [showPlanModal, setShowPlanModal] = useState(false)
  const [newPlan, setNewPlan] = useState<MembershipPlan>({
    planName: 'Custom', category: 'both', duration: 'monthly', price: 1500, joiningFee: 0
  })

  // UPI payment modal state
  const [showUPIModal, setShowUPIModal] = useState(false)
  const [upiConfig, setUpiConfig] = useState<{ upi_id: string; merchant_name: string; merchant_code?: string | null; currency?: string } | null>(null)

  const [form, setForm] = useState({
    name: '',
    phone: '',
    gender: '' as 'male' | 'female' | 'other' | '',
    age: '',
    date_of_birth: '',
    area: '',
    member_number: '',
    plan: 'monthly' as Plan,
    category: 'both' as 'strength' | 'cardio' | 'both',
    custom_months: '',
    start_date: format(new Date(), 'yyyy-MM-dd'),
    admission_fee: '',
    amount: '',
    pending_amount: '',
    payment_mode: 'cash' as PaymentMode,
  })

  // A new owner opened this form several times and left through the sidebar without saving (PostHog, Dec 2026).
  // Losing typed details to a stray tap is easy on a phone, so ask first.
  // Off while saving, so the redirect to the members list after a successful save is never interrupted.
  useUnsavedChangesWarning(
    !loading && (!!created || step !== 'personal' || hasUnsavedMemberInput(form)),
    created ? 'This member is saved but their membership is not. Leave this page?' : UNSAVED_MEMBER_MESSAGE,
  )

  // Plans are local to this page, so the hook rolls back an added plan the server refused.
  const plans = useOptimistic(gymPlans)
  const stepRef = useRef(step)
  stepRef.current = step
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    async function fetchInitialData() {
      // Fetch gym data via API
      const gymRes = await fetch('/api/account/gym')
      const gymJson = await gymRes.json()
      if (!gymRes.ok || !gymJson.data) return
      const gym = gymJson.data
      setGymId(gym.id)
      setGymOnboardingData((gym.onboarding_data as Record<string, any>) ?? {})

      // Fetch next member number via API
      const numRes = await fetch('/api/members/next-number')
      const numJson = await numRes.json()
      if (numRes.ok && numJson.data) {
        const next = numJson.data.next_number
        setNextMemberNumber(next)
        setForm(prev => ({ ...prev, member_number: String(next) }))
      }

      // Fetch plans from onboarding_data
      const plans = (gym.onboarding_data as any)?.plans || []
      setGymPlans(plans)

      // Fetch UPI config for the payment modal
      const upiRes = await fetch('/api/account/upi-config')
      const upiJson = await upiRes.json()
      if (upiRes.ok && upiJson.data) setUpiConfig(upiJson.data)

      const defaultPlan = plans.find((p: MembershipPlan) => p.duration === 'monthly' && p.category === 'both') 
                       || plans.find((p: MembershipPlan) => p.duration === 'monthly')
      if (defaultPlan) {
        setForm(prev => ({
          ...prev,
          amount: String(defaultPlan.price),
          admission_fee: defaultPlan.joiningFee ? String(defaultPlan.joiningFee) : '',
          category: defaultPlan.category || 'both',
        }))
      }
    }
    fetchInitialData().catch(() => setError('Could not load your gym details. Check your internet and reload this page.'))
  }, [])

  // Biometric status drives the "send to device" row on the confirm step. null = not loaded (or failed), so the
  // row stays hidden instead of flickering or defaulting to a tick we cannot back up.
  const [deviceStatus, setDeviceStatus] = useState<{ hasDevice: boolean; connected: boolean } | null>(null)
  const [sendToDevice, setSendToDevice] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetch('/api/biometric/status')
      .then(async res => {
        const json = await res.json()
        if (cancelled || !res.ok || !json.data) return
        setDeviceStatus({ hasDevice: !!json.data.hasDevice, connected: !!json.data.connected })
        setSendToDevice(!!json.data.connected)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const num = parseInt(form.member_number)
    if (!num || !gymId) { setNumError(form.member_number ? '' : 'Member ID is required'); return }
    setCheckingNum(true)
    setNumError('')
    let stale = false
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/members/check-number?number=${num}`)
        const json = await res.json()
        if (!stale) setNumError(json.data?.exists ? `${formatMemberId(num)} is already taken` : '')
      } catch {
        // Could not check: the save itself still refuses a taken number.
      }
      if (!stale) setCheckingNum(false)
    }, 400)
    return () => { stale = true; clearTimeout(timer) }
  }, [form.member_number, gymId])

  function update(field: string, value: string) {
    setForm(prev => {
      const next = { ...prev, [field]: value }
      if (field === 'plan' || field === 'category') {
        const matched = plans.value.find(p => p.duration === next.plan && (p.category || 'both') === next.category)
        if (matched) {
          next.amount = String(matched.price)
          next.admission_fee = matched.joiningFee ? String(matched.joiningFee) : ''
        }
      }
      return next
    })
  }

  // When plan changes, auto-fill price and joining fee from onboarding config
  function selectPlan(plan: Plan) {
    update('plan', plan)
  }

  function handleNextStep(e: React.FormEvent) {
    e.preventDefault()
    if (!form.member_number) { setError('Member ID is required'); return }
    if (numError || checkingNum) return
    if (!form.phone.trim()) { setError('Phone Number is required'); return }
    if (!form.name.trim()) { setError('Full Name is required'); return }
    setError('')
    setStep('membership')
  }

  function handlePreview(e: React.FormEvent) {
    e.preventDefault()
    if (!form.amount) { setError('Membership Fee is required'); return }
    const wrong = [['Admission Fee', form.admission_fee], ['Membership Fee', form.amount], ['Pending Amount', form.pending_amount]]
      .find(([, typed]) => typed && parseRupees(typed) === null)
    if (wrong) { setError(`${wrong[0]}: ${WHOLE_RUPEES_MESSAGE}`); return }
    setError('')

    // If UPI is selected, show the UPI payment modal instead of going to preview
    if (form.payment_mode === 'upi') {
      setShowUPIModal(true)
      return
    }

    setStep('preview')
  }

  async function handleApprove() {
    if (!gymId) { setError('Gym data not loaded. Please wait and try again.'); return }
    if (savingRef.current) return
    savingRef.current = true
    setLoading(true)
    setError('')
    let saved = created

    try {
      if (!saved) {
        const memberNumber = parseInt(form.member_number)
        if (!memberNumber) throw new GymFlowAPIError(400, 'BAD_REQUEST', 'Member ID is required')

        // Create member via API
        const memberPayload = {
          member_number: memberNumber,
          name: form.name.trim(),
          phone: form.phone.trim(),
          pending_amount: parseInt(form.pending_amount) || 0,
          ...(form.gender && { gender: form.gender }),
          ...(form.age && { age: parseInt(form.age) }),
          ...(form.date_of_birth && { date_of_birth: form.date_of_birth }),
          ...(form.area.trim() && { area: form.area.trim() }),
          // True only when the row was shown, enabled and ticked.
          send_to_device: !!deviceStatus?.connected && sendToDevice,
        }
        // Only the very same details: a member saved earlier with another due must not pass as this one.
        const details = JSON.stringify(memberPayload)
        const retrying = unsureRef.current === details
        unsureRef.current = details
        const memberRes = await postSettled(memberSlot, '/api/members', memberPayload)
        // 409 DUPLICATE_REQUEST: an earlier tap reached the server, so look the member up and
        // carry on with their membership.
        const duplicate = await isDuplicateResponse(memberRes)
        const memberJson = duplicate ? null : await memberRes.json()
        if (duplicate || (retrying && memberJson.error?.code === 'CONFLICT')) {
          saved = await findSavedMember(memberNumber, memberPayload.name, memberPayload.phone)
          if (!saved) {
            throw new GymFlowAPIError(409, 'CONFLICT', duplicate
              ? 'Could not confirm that this member was saved. Check the Members list, then try again.'
              : `${formatMemberId(memberNumber)} is already taken`)
          }
        } else if (!memberRes.ok) {
          unsureRef.current = null
          if (memberJson.error?.code === 'CONFLICT') {
            throw new GymFlowAPIError(409, 'CONFLICT', `${formatMemberId(memberNumber)} is already taken`)
          }
          if (memberJson.error?.code === 'PLAN_MEMBER_LIMIT') {
            // Lost a race with another add: show the upgrade card instead of a generic error.
            onCapHit()
            return
          }
          throw new GymFlowAPIError(memberRes.status, memberJson.error?.code ?? 'UNKNOWN', memberJson.error?.message ?? 'Failed to create member')
        } else {
          saved = { id: memberJson.data.id, number: memberNumber }
        }
        setCreated(saved)
        onMemberSaved()
      }
      const member = saved

      // Create membership via API
      const end_date = calcEndDate(form.start_date, form.plan, form.plan === 'custom' ? parseInt(form.custom_months) || 1 : undefined)
      const payload = {
        member_id: member.id,
        plan: form.plan,
        category: form.category,
        start_date: form.start_date,
        end_date,
        amount: parseInt(form.amount, 10) || 0,
        admission_fee: parseInt(form.admission_fee, 10) || 0,
        due_amount: parseInt(form.pending_amount, 10) || 0,
        payment_mode: form.payment_mode,
      }
      const membershipRes = await postSettled(idemSlot, '/api/memberships', payload)
      const membershipJson = await membershipRes.json()
      // 409 DUPLICATE_REQUEST: already saved, carry on as success.
      if (!membershipRes.ok && membershipJson.error?.code !== 'DUPLICATE_REQUEST') {
        throw new GymFlowAPIError(membershipRes.status, membershipJson.error?.code ?? 'UNKNOWN', membershipJson.error?.message ?? 'Failed to create membership')
      }

      // Auto-send welcome WhatsApp message (fire-and-forget, non-blocking).
      if (form.phone && form.phone.replace(/\D/g, '').length >= 10) {
        fetch('/api/whatsapp/automation/welcome', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify({
            memberId: member.id,
            plan: form.plan,
            startDate: form.start_date,
          }),
        }).catch(() => {}) // fire-and-forget
      }

      toast.success('Member added successfully!')
      router.push('/owner/members')
      router.refresh()
    } catch (err) {
      const code = err instanceof GymFlowAPIError ? err.code : ''
      if (code === 'EARLIER_SAVED') {
        setError(`${form.name.trim()} was already saved by your first try, with the details you entered then. Open them in the Members list to check${saved ? '' : ' and add their membership'}.`)
      } else if (saved && code === 'OUTCOME_UNKNOWN') {
        setError(`${form.name.trim()} is saved as ${formatMemberId(saved.number)}. ${plainError(err)}`)
      } else if (saved) {
        setError(`${form.name.trim()} is saved as ${formatMemberId(saved.number)}, but their membership is not. ${plainError(err)} Tap Approve to try the membership again.`)
      } else {
        setError(plainError(err))
        // A taken Member ID is fixed on the first step; anything else can be retried from here.
        if (err instanceof GymFlowAPIError && err.code === 'CONFLICT') setStep('personal')
      }
      setLoading(false)
    } finally {
      savingRef.current = false
    }
  }

  function handleSaveNewPlan(e: React.FormEvent) {
    e.preventDefault()
    if (!gymId) { setPlanError('Gym details are still loading. Please try again.'); return }
    const added = newPlan
    const previous = { plan: form.plan, category: form.category, amount: form.amount, admission_fee: form.admission_fee }
    // Auto-select the newly added plan
    const picked = {
      plan: added.duration as Plan,
      category: added.category,
      amount: String(added.price),
      admission_fee: added.joiningFee ? String(added.joiningFee) : '',
    }
    setForm(prev => ({ ...prev, ...picked }))
    setShowPlanModal(false)
    setPlanError('')

    plans.mutate({
      key: 'new-plan',
      apply: (list) => (list.includes(added) ? list : [...list, added]),
      commit: async () => {
        const updatedPlans = [...gymPlans, added]
        await api.patch('/api/account/gym', { onboarding_data: { plans: updatedPlans } })
        setGymPlans(updatedPlans)
        // Keep the local copy in step so a second plan save does not use the stale original.
        setGymOnboardingData({ ...gymOnboardingData, plans: updatedPlans })
      },
      onSuccess: () => toast.success('Plan added successfully!'),
      onRollback: (err) => {
        // Too late to reopen the dialog once the owner has moved on: the toast says it.
        if (!mounted.current || stepRef.current !== 'membership') return false
        setForm(prev => (
          prev.plan === picked.plan && prev.category === picked.category && prev.amount === picked.amount
            ? { ...prev, ...previous }
            : prev
        ))
        setNewPlan(added)
        setPlanError(`The plan was not saved. ${plainError(err)}`)
        setShowPlanModal(true)
        return true
      },
    })
  }

  const endDate = form.start_date
    ? calcEndDate(form.start_date, form.plan, form.plan === 'custom' ? parseInt(form.custom_months) || 1 : undefined)
    : null

  const admissionFee = parseInt(form.admission_fee, 10) || 0
  const membershipFee = parseInt(form.amount, 10) || 0
  const pendingAmount = parseInt(form.pending_amount, 10) || 0
  const totalAmount = admissionFee + membershipFee - pendingAmount

  const planLabel = form.plan === 'monthly' ? '1 Month' : form.plan === 'quarterly' ? '3 Months' : form.plan === 'annual' ? '1 Year' : `${form.custom_months} Months (Custom)`

  // ── Preview Card ──────────────────────────────────────────────────────────
  if (step === 'preview') {
    return (
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <button onClick={() => setStep(created ? 'membership' : 'personal')} disabled={loading} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 transition-colors">
            <ArrowLeft className="w-4 h-4" />
            Edit
          </button>
          <span className="text-slate-300">/</span>
          <h1 className="text-xl font-bold text-slate-900">Confirm Member</h1>
        </div>

        {error && (
          <div ref={errorRef} role="alert" className="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-2xl text-red-700 text-sm font-medium">{error}</div>
        )}

        <div className="card overflow-hidden mb-4">
          <div className="bg-gradient-to-br from-brand-500 to-brand-600 p-5">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 bg-white/25 rounded-2xl flex items-center justify-center">
                <span className="text-white font-bold text-xl">
                  {form.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                </span>
              </div>
              <div>
                <p className="text-white font-bold text-xl">{form.name}</p>
                <p className="text-white/70 text-sm mt-0.5">{formatMemberId(parseInt(form.member_number) || nextMemberNumber || 0)}</p>
              </div>
            </div>
          </div>

          <div className="p-5 space-y-3">
            <DetailRow icon={<Phone className="w-4 h-4 text-slate-400" />} label="Phone" value={form.phone} />
            {form.gender && <DetailRow icon={<User className="w-4 h-4 text-slate-400" />} label="Gender" value={form.gender.charAt(0).toUpperCase() + form.gender.slice(1)} />}
            {form.age && <DetailRow icon={<User className="w-4 h-4 text-slate-400" />} label="Age" value={`${form.age} yrs`} />}
            {form.date_of_birth && <DetailRow icon={<Calendar className="w-4 h-4 text-slate-400" />} label="Date of Birth" value={formatDate(form.date_of_birth)} />}
            {form.area && <DetailRow icon={<MapPin className="w-4 h-4 text-slate-400" />} label="Area" value={form.area} />}
            <DetailRow icon={<Calendar className="w-4 h-4 text-slate-400" />} label="Plan" value={planLabel} />
            <DetailRow icon={<Calendar className="w-4 h-4 text-slate-400" />} label="Category" value={form.category === 'both' ? 'Strength + Cardio' : form.category.charAt(0).toUpperCase() + form.category.slice(1)} />
            <DetailRow icon={<Calendar className="w-4 h-4 text-slate-400" />} label="Start Date" value={formatDate(form.start_date)} />
            {endDate && <DetailRow icon={<Calendar className="w-4 h-4 text-slate-400" />} label="Expires On" value={formatDate(endDate)} />}
            <DetailRow icon={<CreditCard className="w-4 h-4 text-slate-400" />} label="Payment Mode" value={form.payment_mode.toUpperCase()} />
          </div>

          <div className="mx-5 mb-5 bg-slate-50 rounded-xl p-4 space-y-2">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wide mb-2">Payment Summary</p>
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">Membership Fee</span>
              <span className="font-semibold text-slate-900">{formatCurrency(membershipFee)}</span>
            </div>
            {admissionFee > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-slate-500">Admission Fee</span>
                <span className="font-semibold text-slate-900">{formatCurrency(admissionFee)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm border-t border-slate-200 pt-2">
              <span className="font-bold text-slate-700">Total Collected</span>
              <span className="font-bold text-brand-600">{formatCurrency(totalAmount)}</span>
            </div>
            {pendingAmount > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-red-500 font-medium">Pending Due</span>
                <span className="font-bold text-red-500">{formatCurrency(pendingAmount)}</span>
              </div>
            )}
          </div>
        </div>

        {deviceStatus?.hasDevice && (
          <div className="mb-4">
            <label className={`flex items-center gap-3 min-h-[44px] ${deviceStatus.connected ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
              <input
                type="checkbox"
                className="w-5 h-5 shrink-0 accent-brand-500"
                checked={deviceStatus.connected && sendToDevice}
                disabled={!deviceStatus.connected}
                onChange={e => setSendToDevice(e.target.checked)}
              />
              <span className={`text-sm font-semibold ${deviceStatus.connected ? 'text-slate-700' : 'text-slate-400'}`}>
                {deviceStatus.connected ? "Send member's details to the biometric device" : 'Device not connected'}
              </span>
            </label>
            <p className="text-xs text-slate-400 pl-8">
              {deviceStatus.connected
                ? 'Adds them to the device so you can enrol their fingerprint there.'
                : 'Add them later from Biometric > Quick actions.'}
            </p>
          </div>
        )}

        <div className="grid grid-cols-3 gap-3">
          {created ? (
            <Link href={`/owner/members/${created.id}`}
              className="flex items-center justify-center gap-2 py-3 bg-slate-100 text-slate-700 font-semibold text-sm rounded-2xl hover:bg-slate-200 transition-all"
            >
              <User className="w-4 h-4" />
              Open member
            </Link>
          ) : (
            <Link href="/owner/members"
              className="flex items-center justify-center gap-2 py-3 bg-red-50 text-red-600 font-semibold text-sm rounded-2xl border border-red-200 hover:bg-red-100 transition-all"
            >
              <X className="w-4 h-4" />
              Decline
            </Link>
          )}
          <button onClick={() => setStep(created ? 'membership' : 'personal')} disabled={loading}
            className="disabled:opacity-60 flex items-center justify-center gap-2 py-3 bg-slate-100 text-slate-700 font-semibold text-sm rounded-2xl hover:bg-slate-200 transition-all"
          >
            <Edit2 className="w-4 h-4" />
            Edit
          </button>
          <button onClick={handleApprove} disabled={loading} aria-busy={loading}
            className="flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-semibold text-sm rounded-2xl shadow-md shadow-emerald-200 hover:from-emerald-600 hover:to-emerald-700 transition-all disabled:opacity-60"
          >
            <Check className="w-4 h-4" />
            {loading ? 'Saving...' : 'Approve'}
          </button>
        </div>
      </div>
    )
  }

  // ── Form ──────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Link href="/owner/members" className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 transition-colors">
            <ArrowLeft className="w-4 h-4" />
            Members
          </Link>
          <span className="text-slate-300">/</span>
          <h1 className="text-xl font-bold text-slate-900">Add Member</h1>
        </div>

        {/* Progress Dots */}
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${step === 'personal' ? 'bg-brand-500 w-4' : 'bg-brand-500'} transition-all`} />
          <div className={`w-2 h-2 rounded-full ${step === 'membership' ? 'bg-brand-500 w-4' : 'bg-slate-200'} transition-all`} />
        </div>
      </div>

      <div className="card p-6 md:p-8">
        {error && (
          <div ref={errorRef} role="alert" className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm font-medium">{error}</div>
        )}

        {/* ── Step 1: Personal Details ── */}
        {step === 'personal' && (
          <form onSubmit={handleNextStep} className="space-y-6">
            <h2 className="text-lg font-bold text-slate-800 border-b pb-2 mb-6">Personal Details</h2>
            {created && (
              <p className="text-sm text-slate-600">
                These details are saved.{' '}
                <Link href={`/owner/members/${created.id}/edit`} className="font-semibold text-brand-600 hover:underline">Change them on the member page</Link>.
              </p>
            )}
            
            <fieldset disabled={!!created} className="grid grid-cols-1 md:grid-cols-2 gap-6 min-w-0 disabled:opacity-60">
              {/* Member ID */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">
                  Member ID <span className="text-red-500">*</span>
                </label>
                <div className="flex flex-col gap-1.5">
                  <input type="text" value={form.member_number ? `GF${form.member_number.padStart(4, '0')}` : ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim().toUpperCase()
                      const digits = raw.startsWith('GF') ? raw.slice(2) : raw
                      const num = parseInt(digits, 10)
                      update('member_number', isNaN(num) ? '' : String(num))
                    }}
                    className={`input-field w-full ${numError ? 'border-red-400 focus:ring-red-400' : ''}`}
                    placeholder={nextMemberNumber ? formatMemberId(nextMemberNumber) : 'GF0001'} required />
                  <div className="flex items-center justify-between text-xs">
                    {nextMemberNumber && (
                      <span className="text-slate-400">
                        Sugg: <button type="button" onClick={() => update('member_number', String(nextMemberNumber))}
                          className="text-brand-600 font-semibold hover:underline">{formatMemberId(nextMemberNumber)}</button>
                      </span>
                    )}
                    {checkingNum && <span className="text-slate-400">Checking...</span>}
                    {numError && <span className="text-red-500 font-medium">⚠ {numError}</span>}
                    {!numError && !checkingNum && form.member_number && (
                      <span className="text-emerald-600 font-medium">✓ Available</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Phone */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Phone Number *</label>
                <input type="tel" value={form.phone} onChange={(e) => update('phone', e.target.value)}
                  className="input-field" placeholder="9876543210" maxLength={10} required />
                {form.phone && !isValidPhone(form.phone) && (
                  <p className="text-xs text-amber-600 font-medium mt-1.5 leading-tight">⚠️ Invalid number</p>
                )}
              </div>

              {/* Name */}
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Full Name *</label>
                <input type="text" value={form.name} onChange={(e) => update('name', e.target.value)}
                  className="input-field" placeholder="Rahul Sharma" required autoFocus />
              </div>

              {/* Gender */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Gender</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['male', 'female', 'other'] as const).map((g) => (
                    <button key={g} type="button" onClick={() => update('gender', form.gender === g ? '' : g)}
                      className={`py-2.5 px-1 rounded-xl border-2 text-sm font-semibold transition-all text-center ${
                        form.gender === g ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 bg-surface text-slate-500'
                      }`}
                    >
                      {g === 'male' ? 'Male' : g === 'female' ? 'Female' : 'Other'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Age */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Age</label>
                <input type="number" value={form.age} onChange={(e) => update('age', e.target.value)}
                  className="input-field" placeholder="25" min="1" max="120" />
              </div>

              {/* Date of Birth */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">
                  Date of Birth <span className="text-slate-400 normal-case font-medium">(for birthday wishes)</span>
                </label>
                <input type="date" value={form.date_of_birth} onChange={(e) => update('date_of_birth', e.target.value)}
                  className="input-field" max={format(new Date(), 'yyyy-MM-dd')} />
              </div>

              {/* Area */}
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Area / Locality</label>
                <input
                  type="text"
                  value={form.area}
                  onChange={(e) => update('area', e.target.value)}
                  className="input-field"
                  placeholder="e.g. Anna Nagar, T. Nagar"
                />
              </div>
            </fieldset>

            <div className="pt-6">
              <button type="submit" disabled={!!numError || checkingNum || !form.member_number} className="btn-primary w-full py-3.5 text-base shadow-lg shadow-brand-500/20 disabled:opacity-50 disabled:shadow-none">
                Next: Membership Details →
              </button>
            </div>
          </form>
        )}

        {/* ── Step 2: Membership Details ── */}
        {step === 'membership' && (
          <form onSubmit={handlePreview} className="space-y-6">
            <h2 className="text-lg font-bold text-slate-800 border-b pb-2 mb-6">Membership Details</h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Plan */}
              <div className="md:col-span-2">
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide">Plan *</label>
                  <button type="button" onClick={() => { setPlanError(''); setShowPlanModal(true) }} disabled={plans.isPending('new-plan')} className="disabled:opacity-50 text-xs font-bold text-brand-600 flex items-center gap-1 hover:text-brand-700">
                    <Plus className="w-3 h-3" /> Add Plan
                  </button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {(['monthly', 'quarterly', 'annual', 'custom'] as Plan[]).map((plan) => {
                    const matchedPlan = plans.value.find(p => p.duration === plan && (p.category || 'both') === form.category)
                    const priceHint = matchedPlan ? matchedPlan.price : null
                    return (
                      <button key={plan} type="button" onClick={() => selectPlan(plan)}
                        className={`py-2.5 px-1 rounded-xl border-2 text-sm font-semibold transition-all text-center ${
                          form.plan === plan ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 bg-surface text-slate-500'
                        }`}
                      >
                        <span className="block">{plan === 'monthly' ? '1 Month' : plan === 'quarterly' ? '3 Months' : plan === 'annual' ? '1 Year' : 'Custom'}</span>
                        {priceHint ? <span className="block text-[10px] font-normal mt-0.5 opacity-70">₹{priceHint.toLocaleString('en-IN')}</span> : null}
                      </button>
                    )
                  })}
                </div>
                {form.plan === 'custom' && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <input type="number" min="1" max="24" value={form.custom_months || ''}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, '');
                        update('custom_months', val);
                      }}
                      className="input-field w-32" placeholder="e.g. 2" required />
                    <span className="text-sm text-slate-500 font-medium">months</span>
                  </div>
                )}
              </div>

              {/* Category */}
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Category *</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['strength', 'cardio', 'both'] as const).map((cat) => (
                    <button key={cat} type="button" onClick={() => update('category', cat)}
                      className={`py-2 px-1 rounded-xl border-2 text-sm font-semibold transition-all text-center ${
                        form.category === cat ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 bg-surface text-slate-500'
                      }`}
                    >
                      {cat === 'both' ? 'Strength + Cardio' : cat.charAt(0).toUpperCase() + cat.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Start Date */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Start Date *</label>
                <input type="date" value={form.start_date} onChange={(e) => update('start_date', e.target.value)}
                  className="input-field" required />
                {endDate && <p className="text-xs text-brand-600 font-semibold mt-1.5">✓ Exp: {endDate}</p>}
              </div>
              
              {/* Payment Mode */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Payment Mode *</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['cash', 'upi', 'card'] as PaymentMode[]).map((mode) => (
                    <button key={mode} type="button" onClick={() => update('payment_mode', mode)}
                      className={`py-2 px-1 rounded-xl border-2 text-sm font-semibold transition-all text-center ${
                        form.payment_mode === mode ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 bg-surface text-slate-500'
                      }`}
                    >
                      {mode.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              {/* Fees Row */}
              <div className="md:col-span-2 grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">
                    Adm Fee <span className="text-slate-400 font-normal">opt</span>
                  </label>
                  <input type="number" value={form.admission_fee} onChange={(e) => update('admission_fee', e.target.value)}
                    className="input-field" placeholder="500" min="0" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Mem Fee *</label>
                  <input type="number" value={form.amount} onChange={(e) => update('amount', e.target.value)}
                    className="input-field" placeholder="1500" required min="0" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">
                    Pending <span className="text-slate-400 font-normal">opt</span>
                  </label>
                  <input type="number" value={form.pending_amount} onChange={(e) => update('pending_amount', e.target.value)}
                    className="input-field" placeholder="0" min="0" disabled={!!created} />
                </div>
              </div>

              {/* Payment Summary */}
              {(admissionFee > 0 || membershipFee > 0) && (
                <div className="md:col-span-2 bg-brand-50 rounded-xl px-5 py-4 space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-brand-600">Membership Fee</span>
                    <span className="font-semibold text-brand-700">₹{membershipFee.toLocaleString('en-IN')}</span>
                  </div>
                  {admissionFee > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-brand-600">Admission Fee</span>
                      <span className="font-semibold text-brand-700">₹{admissionFee.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-base border-t border-brand-200 pt-2 mt-2">
                    <span className="font-bold text-brand-700">Total Collected</span>
                    <span className="font-bold text-brand-700">₹{totalAmount.toLocaleString('en-IN')}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-6 flex gap-3">
              <button type="button" onClick={() => setStep('personal')} className="px-6 py-3.5 rounded-xl border-2 border-slate-200 font-semibold text-slate-600 hover:bg-slate-50 transition-colors">
                ← Back
              </button>
              <button type="submit" className="btn-primary flex-1 py-3.5 text-base shadow-lg shadow-brand-500/20">
                Review & Confirm →
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Add Plan Modal */}
      {showPlanModal && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink-900/40 backdrop-blur-sm">
          <div className="bg-surface rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-800">Add New Plan</h3>
              <button onClick={() => setShowPlanModal(false)} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-500 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveNewPlan} className="p-6 space-y-5">
              {planError && <p role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">{planError}</p>}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Category</label>
                <select value={newPlan.category} onChange={e => setNewPlan(p => ({ ...p, category: e.target.value as any }))} className="input-field py-3">
                  <option value="both">Strength + Cardio</option>
                  <option value="strength">Strength</option>
                  <option value="cardio">Cardio</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Duration</label>
                <select value={newPlan.duration} onChange={e => setNewPlan(p => ({ ...p, duration: e.target.value as any, planName: e.target.value === 'monthly' ? 'Monthly' : e.target.value === 'quarterly' ? 'Quarterly' : e.target.value === 'annual' ? 'Annual' : 'Custom' }))} className="input-field py-3">
                  <option value="monthly">1 Month (Monthly)</option>
                  <option value="quarterly">3 Months (Quarterly)</option>
                  <option value="annual">1 Year (Annual)</option>
                  <option value="custom">Custom Duration</option>
                </select>
              </div>
              {newPlan.duration === 'custom' && (
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Number of Months</label>
                  <input type="number" value={newPlan.customDurationMonths || ''} onChange={e => setNewPlan(p => ({ ...p, customDurationMonths: Number(e.target.value) }))} className="input-field py-3" min="1" max="24" placeholder="e.g. 6" required />
                </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Membership Fee (₹)</label>
                  <input type="number" value={newPlan.price === 0 ? '' : newPlan.price} onChange={e => setNewPlan(p => ({ ...p, price: Number(e.target.value) }))} className="input-field py-3" required min="1" placeholder="e.g. 1500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Admission Fee (₹)</label>
                  <input type="number" value={newPlan.joiningFee === 0 ? '' : newPlan.joiningFee} onChange={e => setNewPlan(p => ({ ...p, joiningFee: Number(e.target.value) }))} className="input-field py-3" min="0" placeholder="e.g. 500" />
                </div>
              </div>
              <div className="pt-2">
                <button type="submit" className="btn-primary w-full py-3.5 shadow-md shadow-brand-500/20">Save Plan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* UPI Payment Modal */}
      <UPIPaymentModal
        open={showUPIModal}
        onClose={() => setShowUPIModal(false)}
        onCollectManually={() => {
          setShowUPIModal(false)
          setStep('preview')
        }}
        merchantConfig={upiConfig}
        amount={totalAmount}
        memberName={form.name.trim()}
      />

    </div>
  )
}

function DetailRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-7 h-7 bg-slate-100 rounded-lg flex items-center justify-center flex-shrink-0">{icon}</div>
      <div className="flex-1 flex items-center justify-between">
        <span className="text-sm text-slate-500">{label}</span>
        <span className="text-sm font-semibold text-slate-900">{value}</span>
      </div>
    </div>
  )
}
