'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'
import { addMonths, format, parseISO } from 'date-fns'
import { Eye, Check, X, Loader2 } from 'lucide-react'
import { api, GymFlowAPIError } from '@/lib/api/client'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { removeById } from '@/lib/optimistic/core'
import { optimisticErrorMessage } from '@/lib/optimistic/errors'
import { decideRequest } from '@/lib/optimistic/money'
import { cn, formatCurrency, formatDate, todayIST } from '@/lib/utils'
import { formatMemberId } from '@/types'
import type { OwnerRenewalRequest, DueApproveResult } from '@/types/renewal'
import type { OwnerOnlinePayment } from '@/lib/owner/renewal-data'

interface Props {
  pending: OwnerRenewalRequest[]
  reviewed: OwnerRenewalRequest[]
  /** Razorpay payments of the last 30 days. Read straight from props (no state copy), so router.refresh() updates it. */
  online: OwnerOnlinePayment[]
}

/** `draft` and `error` are set when a failed decision reopens the dialog. */
type Draft = { start?: string; reason?: string }
type Dialog = { kind: 'approve' | 'reject'; req: OwnerRenewalRequest; draft?: Draft; error?: string } | null

/** `stale`: someone else had already decided the request. */
type Outcome = { stale: boolean; collected?: number; newPending?: number }

async function postDecision(path: string, body?: unknown): Promise<Outcome> {
  try {
    const res = await api.post<{ data?: Partial<DueApproveResult> }>(path, body)
    return { stale: false, ...res.data }
  } catch (err) {
    // Not a failure to undo: the request must not come back as pending.
    if (err instanceof GymFlowAPIError && err.code === 'NOT_PENDING') return { stale: true }
    throw err
  }
}

// Built once: building costs far more than formatting, and these run for every row.
const timestampFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
})
const dayFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
})

function fmtTimestamp(iso: string): string {
  return timestampFormat.format(new Date(iso))
}

function fmtDay(iso: string): string {
  return dayFormat.format(new Date(iso))
}

// Same rule as the server: start + months, formatted yyyy-MM-dd.
function endDateFor(start: string, months: number): string {
  return format(addMonths(parseISO(start), months), 'yyyy-MM-dd')
}

export function RenewalsClient({ pending: pendingProp, reviewed: reviewedProp, online }: Props) {
  const [tab, setTab] = useState<'pending' | 'reviewed'>('pending')
  const serverLists = useMemo(() => ({ pending: pendingProp, reviewed: reviewedProp }), [pendingProp, reviewedProp])
  const { value, mutate, isPending } = useOptimistic(serverLists, 'renewals')
  const { pending, reviewed } = value

  const [dialog, setDialog] = useState<Dialog>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<{ text: string; info?: boolean } | null>(null)
  const [cardError, setCardError] = useState<{ id: string; text: string } | null>(null)
  const [proofImage, setProofImage] = useState<string | null>(null)
  // Read by a rollback that happens after later renders.
  const openRef = useRef({ busy: false, mounted: false })
  openRef.current.busy = dialog !== null || proofImage !== null
  useEffect(() => {
    openRef.current.mounted = true
    return () => { openRef.current.mounted = false }
  }, [])

  async function viewProof(req: OwnerRenewalRequest) {
    if (busyId === req.id) return
    setBusyId(req.id)
    setCardError(null)
    // Open the tab synchronously so popup blockers allow it; point it at the PDF once known.
    let win: Window | null = null
    try {
      const res = await api.get<{ success: true; data: { url: string; isPdf: boolean } }>(`/api/renewal-requests/${req.id}/proof`)
      const { url, isPdf } = res.data
      if (isPdf) {
        win = window.open(url, '_blank', 'noopener,noreferrer')
        if (!win) window.location.href = url
      } else {
        setProofImage(url)
      }
    } catch (err) {
      setCardError({ id: req.id, text: err instanceof GymFlowAPIError ? err.message : 'Could not load the proof.' })
    } finally {
      setBusyId(current => (current === req.id ? null : current))
    }
  }

  function decide(kind: 'approve' | 'reject', req: OwnerRenewalRequest, draft: Draft = {}) {
    const decision = {
      status: kind === 'approve' ? 'approved' as const : 'rejected' as const,
      reviewedAt: new Date().toISOString(),
      rejectReason: draft.reason,
    }
    setDialog(null)
    setMessage(null)

    void mutate({
      key: req.id,
      apply: lists => decideRequest(lists, req, decision),
      commit: () => postDecision(
        `/api/renewal-requests/${req.id}/${kind}`,
        kind === 'reject' ? { reason: draft.reason } : draft.start ? { start_date: draft.start } : undefined,
      ),
      // Already decided elsewhere: we do not know how, so only take it out of Pending and let the refresh show it.
      confirm: ({ stale }) => lists => stale
        ? { ...lists, pending: removeById(lists.pending, req.id) }
        : decideRequest(lists, req, decision),
      onSuccess: ({ stale, collected, newPending }) => {
        if (stale) setMessage({ text: 'This request was already handled.', info: true })
        else if (kind === 'reject') setMessage({ text: 'Request rejected' })
        else if (req.kind !== 'due') setMessage({ text: 'Membership renewed' })
        else if (collected !== undefined && newPending !== undefined) {
          const lower = collected < req.amount ? ` (the member's balance was lower than the ${formatCurrency(req.amount)} requested)` : ''
          setMessage({ text: `Dues updated: ${formatCurrency(collected)} collected, ${formatCurrency(newPending)} still pending${lower}` })
        }
      },
      onRollback: err => {
        const open = openRef.current
        const error = optimisticErrorMessage(err)
        if (open.mounted && err instanceof GymFlowAPIError && err.code === 'NOTHING_DUE') {
          setMessage({ text: err.message, info: true })
        } else if (open.mounted && !open.busy) {
          setDialog({ kind, req, draft, error })
        } else {
          toast.error(`${req.memberName}: ${error}`)
        }
        return true
      },
    })
  }

  return (
    <div className="space-y-4 md:space-y-5 w-full max-w-4xl mx-auto">
      <div>
        <h1 className="text-lg sm:text-xl md:text-2xl font-bold text-slate-900">Renewals</h1>
        <p className="text-sm text-slate-500">Renewal and dues payment requests</p>
      </div>

      <div className="inline-flex rounded-xl bg-slate-100 p-1">
        {([['pending', `Pending (${pending.length})`], ['reviewed', 'Reviewed']] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              'px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors',
              tab === key ? 'bg-surface-card text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {message && (
        <div role="status" className={cn(
          'rounded-xl border text-sm font-medium px-4 py-2.5 flex items-center justify-between',
          message.info ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700',
        )}>
          <span>{message.text}</span>
          <button onClick={() => setMessage(null)} aria-label="Dismiss"><X className="w-4 h-4" /></button>
        </div>
      )}

      {tab === 'pending' ? (
        pending.length === 0 ? <Empty /> : (
          <div className="space-y-3">
            {pending.map(req => (
              <div key={req.id} className="card p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-bold text-slate-900 text-sm">{req.memberName}</p>
                      <span className="text-xs text-slate-400">{formatMemberId(req.memberNumber)}</span>
                    </div>
                    <p className="text-xs text-slate-400">{req.memberPhone}</p>
                    <PlanLine req={req} className="text-sm text-slate-700 mt-1.5" />
                  </div>
                  <p className="font-bold text-slate-900 flex-shrink-0">{formatCurrency(req.amount)}</p>
                </div>
                <div className="text-xs text-slate-500 space-y-0.5">
                  <p>Submitted {fmtTimestamp(req.createdAt)}</p>
                  {req.transactionId && <p>Transaction ID: <span className="font-medium text-slate-700 break-all">{req.transactionId}</span></p>}
                  {req.notes && <p>Note: <span className="text-slate-700">{req.notes}</span></p>}
                </div>
                {cardError?.id === req.id && <p role="alert" className="text-sm text-red-600">{cardError.text}</p>}
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => viewProof(req)}
                    disabled={busyId === req.id}
                    className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-lg border border-surface-border bg-surface-card text-slate-700 hover:bg-surface-secondary disabled:opacity-60"
                  >
                    {busyId === req.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />} View proof
                  </button>
                  <button
                    onClick={() => { setCardError(null); setDialog({ kind: 'approve', req }) }}
                    disabled={busyId === req.id}
                    className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-60"
                  >
                    <Check className="w-4 h-4" /> Approve
                  </button>
                  <button
                    onClick={() => { setCardError(null); setDialog({ kind: 'reject', req }) }}
                    disabled={busyId === req.id}
                    className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-lg bg-red-500 text-white hover:bg-red-600 disabled:opacity-60"
                  >
                    <X className="w-4 h-4" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : reviewed.length === 0 ? <Empty /> : (
        <div className="space-y-3">
          {reviewed.map(req => (
            <div key={req.id} aria-busy={isPending(req.id)} className={cn('card p-4', isPending(req.id) && 'opacity-60')}>
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-bold text-slate-900 text-sm">{req.memberName}</p>
                    <span className="text-xs text-slate-400">{formatMemberId(req.memberNumber)}</span>
                  </div>
                  <PlanLine req={req} className="text-sm text-slate-700 mt-1" />
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isPending(req.id) ? 'Saving...' : `${req.status === 'approved' ? 'Approved' : 'Rejected'} ${fmtDay(req.reviewedAt ?? req.createdAt)}`}
                  </p>
                  {req.status === 'rejected' && req.rejectReason && (
                    <p className="text-xs text-slate-500 mt-1">Reason: {req.rejectReason}</p>
                  )}
                </div>
                <div className="text-right flex-shrink-0 space-y-1">
                  <p className="font-bold text-slate-900">{formatCurrency(req.amount)}</p>
                  <span className={cn(
                    'inline-block text-xs font-semibold px-2 py-0.5 rounded-full',
                    isPending(req.id) ? 'bg-slate-100 text-slate-700'
                      : req.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700',
                  )}>
                    {isPending(req.id) ? 'Saving' : req.status === 'approved' ? 'Approved' : 'Rejected'}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {online.length > 0 && <OnlinePayments payments={online} />}

      {dialog?.kind === 'approve' && (
        <ApproveDialog
          req={dialog.req} draft={dialog.draft} error={dialog.error}
          onClose={() => setDialog(null)} onSubmit={draft => decide('approve', dialog.req, draft)}
        />
      )}
      {dialog?.kind === 'reject' && (
        <RejectDialog
          req={dialog.req} draft={dialog.draft} error={dialog.error}
          onClose={() => setDialog(null)} onSubmit={draft => decide('reject', dialog.req, draft)}
        />
      )}
      {proofImage && <ProofOverlay url={proofImage} onClose={() => setProofImage(null)} />}
    </div>
  )
}

function PlanLine({ req, className }: { req: OwnerRenewalRequest; className: string }) {
  if (req.kind === 'due') {
    return (
      <p className={className}>
        <span className="inline-block text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">Dues payment</span>
      </p>
    )
  }
  // A custom plan shows its length ("6 months"); the word "custom" tells the owner nothing.
  const length = req.duration === 'custom' && req.months ? `${req.months} months` : req.duration
  return <p className={className}>{req.planName} {length && <span className="text-slate-400">({length})</span>}</p>
}

const METHOD_LABEL: Record<string, string> = {
  upi: 'UPI', card: 'Card', netbanking: 'Net banking', wallet: 'Wallet', emi: 'EMI', paylater: 'Pay later',
}

const REVIEW_REASON: Record<NonNullable<OwnerOnlinePayment['reviewReason']>, string> = {
  excess: 'The member paid more than the amount due.',
  second_payment: 'The member paid twice for the same order.',
  mismatch: 'The amount paid does not match the order.',
  refunded_before_apply: 'The payment was refunded before it could be recorded.',
  repeat_payment: 'This was paid again after it was already recorded.',
}

const badge = 'inline-block text-xs font-semibold px-2 py-0.5 rounded-full'

function OnlinePayments({ payments }: { payments: OwnerOnlinePayment[] }) {
  return (
    <section className="space-y-3" aria-labelledby="online-payments-title">
      <div>
        <h2 id="online-payments-title" className="text-base font-bold text-slate-900">Online payments</h2>
        <p className="text-sm text-slate-500">Paid through Razorpay in the last 30 days. Recorded automatically.</p>
      </div>
      {payments.map(p => (
        <div key={p.id} className="card p-4">
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <p className="font-bold text-slate-900 text-sm">{p.memberName}</p>
              <p className="text-sm text-slate-700 mt-1">
                {p.kind === 'due'
                  ? <span className={cn(badge, 'bg-amber-50 text-amber-700')}>Dues payment</span>
                  : p.planName ?? 'Renewal'}
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                {p.method ? `${METHOD_LABEL[p.method] ?? p.method} · ` : ''}{fmtTimestamp(p.appliedAt ?? p.createdAt)}
              </p>
              {p.status === 'needs_review' && p.reviewReason && (
                <p className="text-xs text-slate-500 mt-1">{REVIEW_REASON[p.reviewReason] ?? 'Check this payment in your Razorpay dashboard.'}</p>
              )}
            </div>
            <div className="text-right flex-shrink-0 space-y-1">
              <p className="font-bold text-slate-900">{formatCurrency(p.amount)}</p>
              <div className="flex flex-col items-end gap-1">
                {p.status === 'needs_review' && <span className={cn(badge, 'bg-amber-50 text-amber-700')}>Needs review</span>}
                {p.excessAmount > 0 && <span className={cn(badge, 'bg-amber-50 text-amber-700')}>Excess {formatCurrency(p.excessAmount)} to refund</span>}
                {p.refundedPaise > 0 && <span className={cn(badge, 'bg-slate-100 text-slate-700')}>Refunded {formatCurrency(p.refundedPaise / 100)}</span>}
                {p.disputed && <span className={cn(badge, 'bg-red-50 text-red-700')}>Disputed</span>}
              </div>
            </div>
          </div>
        </div>
      ))}
    </section>
  )
}

function Empty() {
  return (
    <div className="card p-12 text-center">
      <p className="text-slate-500 font-medium">No payment requests yet.</p>
      <p className="text-slate-400 text-sm mt-1">When a member renews or pays dues from the app, it appears here.</p>
    </div>
  )
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return null
  return createPortal(
    <div className="modal-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink-900/60 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-surface-card border border-surface-border p-5 space-y-4" onClick={e => e.stopPropagation()}>
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  )
}

type DialogProps = {
  req: OwnerRenewalRequest
  draft?: Draft
  error?: string
  onClose: () => void
  onSubmit: (draft: Draft) => void
}

function ApproveDialog(props: DialogProps) {
  return props.req.kind === 'due' ? <DueApproveDialog {...props} /> : <RenewalApproveDialog {...props} />
}

function DueApproveDialog({ req, error, onClose, onSubmit }: DialogProps) {
  return (
    <Modal title="Confirm dues payment" onClose={onClose}>
      <p className="text-sm text-slate-700">
        Mark {formatCurrency(req.amount)} of <span className="font-semibold">{req.memberName}</span>&apos;s dues as paid by UPI.
      </p>
      <p className="text-xs text-slate-500">Check your UPI app first: GymFlow cannot see the payment.</p>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2 justify-end">
        <button onClick={onClose} className="px-3 py-2 text-sm font-semibold text-slate-500">Cancel</button>
        <button
          onClick={() => onSubmit({})}
          className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-500 text-white hover:bg-emerald-600"
        >
          Confirm payment
        </button>
      </div>
    </Modal>
  )
}

function RenewalApproveDialog({ req, draft, error, onClose, onSubmit }: DialogProps) {
  const today = todayIST()
  const [start, setStart] = useState(draft?.start ?? today)
  const end = start && req.months ? endDateFor(start, req.months) : null
  const stillRunning = req.currentEndDate !== null && req.currentEndDate >= today

  return (
    <Modal title="Approve renewal" onClose={onClose}>
      <div className="text-sm space-y-1">
        <p className="text-slate-700"><span className="font-semibold">{req.memberName}</span>: {req.planName}</p>
        <p className="text-slate-700">Amount: <span className="font-semibold">{formatCurrency(req.amount)}</span></p>
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-slate-500" htmlFor="renew-start">Start date</label>
        <input id="renew-start" type="date" value={start} onChange={e => setStart(e.target.value)} className="input-field w-full" />
        {end && (
          <p className="text-sm text-slate-700">
            {start === today ? `Starts today (${formatDate(start)})` : `Starts ${formatDate(start)}`}, ends {formatDate(end)}
          </p>
        )}
        {stillRunning && req.currentEndDate && (
          <p className="text-xs text-amber-700">Current plan runs until {formatDate(req.currentEndDate)}. Renewing starts the new plan on the date above.</p>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2 justify-end">
        <button onClick={onClose} className="px-3 py-2 text-sm font-semibold text-slate-500">Cancel</button>
        <button
          disabled={!start}
          onClick={() => onSubmit({ start })}
          className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-60"
        >
          Approve and renew
        </button>
      </div>
    </Modal>
  )
}

function RejectDialog({ req, draft, error, onClose, onSubmit }: DialogProps) {
  const [reason, setReason] = useState(draft?.reason ?? '')
  const trimmed = reason.trim()
  const valid = trimmed.length >= 3 && trimmed.length <= 300

  return (
    <Modal title="Reject renewal" onClose={onClose}>
      <p className="text-sm text-slate-700">{req.memberName}: {req.planName}, {formatCurrency(req.amount)}</p>
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-slate-500" htmlFor="reject-reason">Reason (shown to the member)</label>
        <textarea
          id="reject-reason"
          value={reason}
          onChange={e => setReason(e.target.value)}
          maxLength={300}
          rows={3}
          className="input-field w-full"
          placeholder="e.g. Payment not received in our account"
        />
        <p className="text-xs text-slate-400 text-right">{reason.length}/300</p>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2 justify-end">
        <button onClick={onClose} className="px-3 py-2 text-sm font-semibold text-slate-500">Cancel</button>
        <button
          disabled={!valid}
          onClick={() => onSubmit({ reason: trimmed })}
          className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-red-500 text-white hover:bg-red-600 disabled:opacity-60"
        >
          Reject request
        </button>
      </div>
    </Modal>
  )
}

function ProofOverlay({ url, onClose }: { url: string; onClose: () => void }) {
  const [mounted, setMounted] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return null
  return createPortal(
    <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-ink-900/90 p-4" onClick={onClose}>
      <button onClick={onClose} aria-label="Close" className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center">
        <X className="w-5 h-5" />
      </button>
      {failed ? (
        <p className="rounded-lg bg-white/10 px-4 py-3 text-sm text-white" onClick={e => e.stopPropagation()}>
          The proof could not be loaded. Close this and try again, or ask the member to upload it again.
        </p>
      ) : (
        // ph-no-capture: session recordings mask text but not pictures, and a proof shows names and bank details.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="Payment proof" onError={() => setFailed(true)} className="ph-no-capture max-w-full max-h-full object-contain rounded-lg" onClick={e => e.stopPropagation()} />
      )}
    </div>,
    document.body,
  )
}
