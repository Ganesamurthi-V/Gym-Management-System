'use client'

import { BarChart3, History, Receipt } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { fmtDate, formatInr } from './format'

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm font-medium break-all">{value}</dd>
    </div>
  )
}

const PAYMENT_STATUS: Record<string, string> = { paid: 'Paid', pending: 'Pending', failed: 'Failed' }

export function PaymentInfoCard({ gym }: { gym: any }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Receipt className="size-4" /> Payment Information</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-4">
          <Detail label="Last Amount" value={formatInr(gym.last_payment_amount)} />
          <Detail label="Payment Method" value={gym.last_payment_method || '—'} />
          <Detail label="Transaction ID" value={gym.last_transaction_id || '—'} />
          <Detail label="Payment Date" value={fmtDate(gym.last_payment_date)} />
          <Detail label="Payment Status" value={PAYMENT_STATUS[gym.last_payment_status] ?? '—'} />
        </dl>
      </CardContent>
    </Card>
  )
}

export function UsageStatsCard({ usage }: { usage: any }) {
  const n = (v: unknown) => Number(v ?? 0).toLocaleString('en-IN')
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><BarChart3 className="size-4" /> Usage Statistics</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Detail label="Members" value={n(usage?.total_members)} />
          <Detail label="Revenue" value={formatInr(usage?.total_revenue)} />
          <Detail label="Attendance" value={n(usage?.total_attendance)} />
          <Detail label="WhatsApp" value={`${n(usage?.whatsapp_sent)} msgs`} />
          <Detail label="Payments" value={n(usage?.total_payments)} />
          <Detail label="Reports" value={n(usage?.reports_generated)} />
          <Detail label="Storage" value={`${(Number(usage?.storage_used_kb ?? 0) / 1024).toFixed(1)} MB`} />
          <Detail label="Last Active" value={fmtDate(usage?.last_active_at)} />
        </dl>
      </CardContent>
    </Card>
  )
}

/** Same filter as the mobile History tab: paid-plan activations from the audit timeline. */
export function RenewalHistoryCard({ timeline }: { timeline: any[] }) {
  const renewals = timeline.filter(l => l.new_plan && l.new_plan !== 'trial' && String(l.action).toLowerCase().includes('activat'))
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><History className="size-4" /> Renewal History</CardTitle>
      </CardHeader>
      <CardContent>
        {renewals.length === 0 ? (
          <p className="text-muted-foreground py-2 text-center text-sm">No renewal history yet.</p>
        ) : (
          <ul className="divide-y">
            {renewals.map(log => (
              <li key={log.id} className="flex items-center gap-3 py-2.5 text-sm">
                <Badge variant={log.new_plan === 'lifetime' ? 'success' : log.new_plan === 'yearly' ? 'info' : 'secondary'} className="uppercase">
                  {log.new_plan}
                </Badge>
                <span className="min-w-0 flex-1">
                  {fmtDate(log.created_at)}{log.new_expiry ? ` to ${fmtDate(log.new_expiry)}` : ''}
                </span>
                <span className="text-muted-foreground text-xs uppercase">{log.new_status || 'active'}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
