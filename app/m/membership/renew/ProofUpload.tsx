'use client'

import { useState } from 'react'
import { Loader2, Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import { focusRing } from './UpiPayPanel'
import { clearPaymentDraft } from './paymentDraft'
import { MAX_SEND_BYTES, shrinkProof } from './shrinkProof'

const MAX_BYTES = 10 * 1024 * 1024
const ALLOWED = ['image/jpeg', 'image/png', 'application/pdf']

/**
 * Proof file + optional transaction ID + submit. `onSubmit` returns an error message to show, or null on
 * success (the parent then refreshes the page). `disabled` blocks submit (e.g. an invalid amount).
 */
export default function ProofUpload({
  onSubmit,
  disabled = false,
}: {
  onSubmit: (file: File, transactionId: string) => Promise<string | null>
  disabled?: boolean
}) {
  const [file, setFile] = useState<File | null>(null)
  const [txn, setTxn] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  // Stays locked after the server accepts it, while the page refreshes, so it cannot be sent twice.
  const [sent, setSent] = useState(false)

  const onFile = (f: File | null) => {
    setError(null)
    if (!f) { setFile(null); return }
    if (!ALLOWED.includes(f.type)) { setFile(null); setError('Please choose a JPG, PNG or PDF file.'); return }
    if (f.size > MAX_BYTES) { setFile(null); setError('That file is larger than 10 MB. Please choose a smaller one.'); return }
    if (f.type === 'application/pdf' && f.size > MAX_SEND_BYTES) { setFile(null); setError('That PDF is larger than 4 MB. Please send a screenshot of the payment instead.'); return }
    setFile(f)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting || sent || disabled || !file) return
    setSubmitting(true)
    setError(null)
    try {
      const small = await shrinkProof(file)
      if (!small) { setError('That photo is too large to send. Please send a screenshot instead.'); return }
      const message = await onSubmit(small, txn.trim())
      if (!message) {
        clearPaymentDraft()
        setSent(true)
      }
      setError(message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form id="proof-upload" onSubmit={submit} className="mt-3 scroll-mt-4 space-y-4">
      <div>
        <label htmlFor="proof-file" className="mb-1 block text-sm font-semibold text-slate-700">
          Payment screenshot or PDF
        </label>
        <input
          id="proof-file"
          type="file"
          accept="image/jpeg,image/png,application/pdf"
          onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          className={cn('block min-h-[44px] w-full rounded-2xl border border-surface-border bg-surface-card p-2 text-sm text-slate-600 file:mr-3 file:rounded-full file:border-0 file:bg-brand-500 file:px-3 file:py-2 file:text-sm file:font-bold file:text-white', focusRing)}
        />
        <p className="mt-1 text-xs text-slate-500">JPG or PNG up to 10 MB, or PDF up to 4 MB.</p>
      </div>
      <div>
        <label htmlFor="proof-txn" className="mb-1 block text-sm font-semibold text-slate-700">
          UTR / transaction ID, optional
        </label>
        <input
          id="proof-txn"
          type="text"
          maxLength={100}
          value={txn}
          onChange={(e) => setTxn(e.target.value)}
          className={cn('block min-h-[44px] w-full rounded-2xl border border-surface-border bg-surface-card px-4 text-sm text-slate-900', focusRing)}
        />
      </div>

      {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
      {sent && <p role="status" className="text-sm font-medium text-emerald-600">Sent to your gym. Waiting for them to confirm.</p>}

      {/* Sticky so it stays reachable on a long page, offset to clear the floating bottom nav. */}
      <div className="sticky bottom-[calc(var(--bottom-nav-height)+var(--pwa-safe-bottom)+1rem)] z-10">
      <button
        type="submit"
        disabled={!file || submitting || sent || disabled}
        aria-busy={submitting}
        className={cn('flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-brand-500 px-4 text-sm font-bold text-white shadow-lg shadow-brand-900/20 disabled:opacity-50', focusRing)}
      >
        {submitting ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Upload aria-hidden="true" className="h-4 w-4" />}
        {submitting ? 'Submitting…' : sent ? 'Submitted' : 'Submit for confirmation'}
      </button>
      </div>
    </form>
  )
}
