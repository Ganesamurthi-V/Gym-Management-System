'use client'

import { useCallback, useEffect, useState } from 'react'
import { Activity, AlertCircle, Loader2, MessageCircle, RefreshCw, Shield, UserPlus } from 'lucide-react'

import { StatusBadge, type StatusTone } from '@/components/dashboard/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { fmtDateTime } from './format'

interface ActivityEvent {
  id: string
  type: 'member_added' | 'whatsapp_sent' | 'subscription_event'
  title: string
  subtitle?: string
  meta?: string
  timestamp: string
  color: string
}

const ICON = { member_added: UserPlus, whatsapp_sent: MessageCircle, subscription_event: Shield }

const SUMMARY = [
  { type: 'member_added', label: 'Members Added' },
  { type: 'whatsapp_sent', label: 'WhatsApp Sent' },
  { type: 'subscription_event', label: 'Subscription Events' },
] as const

// Same colour mapping as the mobile app's eventTone().
function tone(color: string): StatusTone {
  if (color === 'emerald' || color === 'green') return 'success'
  if (color === 'red') return 'error'
  if (color === 'amber') return 'warning'
  if (color === 'indigo' || color === 'sky') return 'info'
  return 'neutral'
}

export function ActivityLogCard({ gymId }: { gymId: string }) {
  const [events, setEvents] = useState<ActivityEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/gyms/${gymId}/logs?limit=60`)
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Failed to load activity logs')
      setEvents(json.events ?? [])
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [gymId])

  useEffect(() => { load() }, [load])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Activity className="size-4" /> Activity Log</CardTitle>
        <CardDescription>All actions taken in this gym account</CardDescription>
        <CardAction>
          <Button size="sm" variant="ghost" onClick={load} disabled={loading} aria-label="Refresh activity log">
            {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-destructive flex items-center gap-2 text-sm"><AlertCircle className="size-4" /> {error}</p>
            <Button size="sm" variant="outline" onClick={load}>Retry</Button>
          </div>
        ) : loading && events.length === 0 ? (
          <p className="text-muted-foreground py-4 text-center text-sm">Loading activity logs...</p>
        ) : events.length === 0 ? (
          <p className="text-muted-foreground py-4 text-center text-sm">No activity recorded yet.</p>
        ) : (
          <>
            <dl className="grid grid-cols-3 gap-2">
              {SUMMARY.map(s => (
                <div key={s.type} className="bg-muted/30 rounded-lg border p-2.5">
                  <dt className="text-muted-foreground text-xs">{s.label}</dt>
                  <dd className="text-lg font-medium tabular-nums">{events.filter(e => e.type === s.type).length}</dd>
                </div>
              ))}
            </dl>
            <ul className="max-h-96 divide-y overflow-y-auto">
              {events.map(e => {
                const Icon = ICON[e.type] ?? Activity
                return (
                  <li key={e.id} className="flex items-start gap-3 py-2.5">
                    <span className="bg-muted mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border">
                      <Icon className="text-muted-foreground size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium break-words">{e.title}</p>
                      {e.subtitle && <p className="text-muted-foreground text-xs break-words">{e.subtitle}</p>}
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="text-muted-foreground text-xs">{fmtDateTime(e.timestamp)}</span>
                        {e.meta && <StatusBadge tone={tone(e.color)}>{e.meta}</StatusBadge>}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  )
}
