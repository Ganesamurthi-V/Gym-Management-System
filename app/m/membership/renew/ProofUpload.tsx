'use client'

import { useState } from 'react'
import { Loader2, Upload } from 'lucide-react'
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
    <form id="proof-upload" onSubmit={submit} className="mt-3 scroll-mt-4 space-y-3.5">
      <div className="tile space-y-4 p-[18px]">
        <div>
          {/* The native input stays in the tab order, visually hidden; the dashed box is its label. */}
          <input
            id="proof-file"
            type="file"
            accept="image/jpeg,image/png,application/pdf"
            aria-describedby="proof-file-hint"
            onChange={(e) => onFile(e.target.files?.[0] ?? null)}
            className="peer sr-only"
          />
          <label
            htmlFor="proof-file"
            className="flex min-h-[104px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[20px] border-2 border-dashed border-slate-400 bg-surface-secondary px-3 py-3 text-center text-base font-semibold text-slate-900 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emphasis"
          >
            <Upload aria-hidden="true" className="h-6 w-6 shrink-0 text-slate-600" />
            <span className="max-w-full break-all">{file ? file.name : 'Add screenshot or PDF'}</span>
          </label>
          <p id="proof-file-hint" className="mt-1.5 text-sm text-slate-500">JPG or PNG up to 10 MB, or PDF up to 4 MB</p>
        </div>
        <div>
          <label htmlFor="proof-txn" className="mb-2 block text-[15px] font-semibold text-slate-900">
            Transaction ID, optional
          </label>
          <input
            id="proof-txn"
            type="text"
            maxLength={100}
            value={txn}
            placeholder="UTR number"
            onChange={(e) => setTxn(e.target.value)}
            className="pill-field"
          />
        </div>
      </div>

      {error && <p role="alert" className="text-[15px] font-medium text-red-600">{error}</p>}
      {sent && <p role="status" className="text-[15px] font-medium text-emerald-600">Sent to your gym. Waiting for them to confirm.</p>}

      <button type="submit" disabled={!file || submitting || sent || disabled} aria-busy={submitting} className="pill-btn">
        {submitting ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Upload aria-hidden="true" className="h-4 w-4" />}
        {submitting ? 'Submitting…' : sent ? 'Submitted' : 'Submit for confirmation'}
      </button>
    </form>
  )
}
