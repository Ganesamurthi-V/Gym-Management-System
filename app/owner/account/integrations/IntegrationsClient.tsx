'use client'

import Link from 'next/link'
import { ChevronLeft, CreditCard } from 'lucide-react'
import UPIQRSetup from '@/components/upi/UPIQRSetup'
import RazorpayConnect from '@/components/razorpay/RazorpayConnect'
import type { RazorpayStatus } from '@/types/razorpay'
import type { UPIConfig } from '../upi-actions'
import { tourAttr } from '@/lib/tours/anchors'
import AiConnectorCard, { type AiActivityRow } from '../AiConnectorCard'

interface Props {
  upiConfig: UPIConfig | null
  razorpayStatus: RazorpayStatus
  /** null when the flag or audit read failed: the card is hidden rather than shown with wrong data. */
  aiConnector: { enabled: boolean; mcpUrl: string; activity: AiActivityRow[] } | null
}

export function IntegrationsClient({ upiConfig: initialUpiConfig, razorpayStatus, aiConnector }: Props) {
  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3" {...tourAttr('integrationsHeader')}>
        <Link
          href="/owner/account"
          aria-label="Back to Account Settings"
          className="w-9 h-9 flex items-center justify-center rounded-xl bg-surface border border-slate-200 text-slate-500 hover:bg-slate-50 transition-all"
        >
          <ChevronLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">Integrations</h1>
          <p className="text-sm text-slate-400 mt-0.5">Payments and AI assistant connections for your gym</p>
        </div>
      </div>

      {/* UPI QR Code Setup */}
      <div className="card p-5 space-y-4" {...tourAttr('integrationsUpi')}>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 bg-violet-100 rounded-lg flex items-center justify-center">
            <svg className="w-4 h-4 text-violet-600" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 6.75h.75v.75h-.75zM6.75 16.5h.75v.75h-.75zM16.5 6.75h.75v.75h-.75zM13.5 13.5h.75v.75h-.75zM13.5 19.5h.75v.75h-.75zM19.5 13.5h.75v.75h-.75zM19.5 19.5h.75v.75h-.75zM16.125 16.125h.75v.75h-.75z" />
            </svg>
          </div>
          <div>
            <p className="text-xs font-bold text-violet-600 uppercase tracking-widest">UPI Payment QR Code</p>
            <p className="text-xs text-slate-400 mt-0.5">Upload your merchant QR to generate dynamic payment codes for members</p>
          </div>
        </div>
        <UPIQRSetup initialConfig={initialUpiConfig} />
      </div>

      {/* Razorpay online payments. Hidden entirely when the feature is not configured or not enabled for this gym. */}
      {razorpayStatus.available && (
        <div className="card p-5 space-y-4" {...tourAttr('integrationsOnline')}>
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-brand-100 rounded-lg flex items-center justify-center">
              <CreditCard className="w-4 h-4 text-brand-600" />
            </div>
            <div>
              <p className="text-xs font-bold text-brand-600 uppercase tracking-widest">Online payments</p>
              <p className="text-xs text-slate-400 mt-0.5">Let members pay renewals and dues by UPI or card, recorded automatically</p>
            </div>
          </div>
          <RazorpayConnect status={razorpayStatus} />
        </div>
      )}

      {aiConnector && <AiConnectorCard {...aiConnector} />}
    </div>
  )
}
