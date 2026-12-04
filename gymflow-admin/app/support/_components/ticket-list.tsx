'use client'

import { useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { CheckCircle2, Search, Star, Trash2, X } from 'lucide-react'

import { StatusBadge, type StatusTone } from '@/components/dashboard/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { Gym, Ticket } from './types'

export type TicketFilter = 'all' | 'tickets' | 'feedback'

function StarRating({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map(n => (
        <Star
          key={n}
          className={cn('size-4', n <= rating ? 'fill-warning text-warning' : 'text-muted-foreground')}
        />
      ))}
      <span className="text-muted-foreground ml-1.5 text-xs font-medium">{rating}.0</span>
    </span>
  )
}

function typeTone(type: string): StatusTone {
  if (type === 'high_priority') return 'critical'
  if (type === 'feedback' || type === 'bug') return 'warning'
  return 'info'
}

const RANGE_DAYS: Record<string, number> = { '7d': 7, '30d': 30 }

export function TicketList({
  tickets,
  gyms,
  loading,
  hasResolved,
  onClearResolved,
  onClearOne,
  onResolve,
}: {
  tickets: Ticket[]
  gyms: Gym[]
  loading: boolean
  hasResolved: boolean
  onClearResolved: () => void
  onClearOne: (id: string) => void
  onResolve: (t: Ticket) => void
}) {
  // Filters live in the URL so a refresh (or a shared link) keeps the same view.
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const status = params.get('status') ?? 'all'
  const type = (params.get('type') ?? 'all') as TicketFilter
  const gym = params.get('gym') ?? 'all'
  const range = params.get('range') ?? 'all'
  // Search keeps local state so typing does not wait on the URL round trip.
  const [q, setQ] = useState(params.get('q') ?? '')

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString())
    if (!value || value === 'all') next.delete(key)
    else next.set(key, value)
    const qs = next.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  const active = Boolean(q) || status !== 'all' || type !== 'all' || gym !== 'all' || range !== 'all'
  function clearFilters() {
    setQ('')
    router.replace(pathname, { scroll: false })
  }

  // Tickets carry the gym but not the owner email; the gyms list has it.
  const ownerEmail = new Map(gyms.map(g => [g.id, g.owner?.email ?? '']))
  const gymOptions = [...new Map(tickets.map(t => [t.gym_id, t.gyms?.name ?? 'Unknown gym'])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
  const statusCounts = tickets.reduce<Record<string, number>>((acc, t) => {
    acc[t.status] = (acc[t.status] ?? 0) + 1
    return acc
  }, {})

  const needle = q.trim().toLowerCase()
  const since = RANGE_DAYS[range] ? Date.now() - RANGE_DAYS[range] * 86_400_000 : null
  const filtered = tickets.filter(t => {
    if (type === 'feedback' && t.type !== 'feedback') return false
    if (type === 'tickets' && t.type === 'feedback') return false
    if (status !== 'all' && t.status !== status) return false
    if (gym !== 'all' && t.gym_id !== gym) return false
    if (since && new Date(t.created_at).getTime() < since) return false
    if (needle) {
      const hay = [t.gyms?.name, t.subject, t.message, ownerEmail.get(t.gym_id)].join(' ').toLowerCase()
      if (!hay.includes(needle)) return false
    }
    return true
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full lg:w-80">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <Input
            className="h-7 rounded-[min(var(--radius-md),12px)] pl-8"
            placeholder="Search gym, subject, message, email..."
            aria-label="Search tickets"
            value={q}
            onChange={e => {
              setQ(e.target.value)
              setParam('q', e.target.value)
            }}
          />
        </div>

        <Select value={status} onValueChange={v => setParam('status', v)}>
          <SelectTrigger size="sm" className="w-full sm:w-40" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses ({tickets.length})</SelectItem>
            {Object.entries(statusCounts).map(([s, n]) => (
              <SelectItem key={s} value={s} className="capitalize">{s.replace('_', ' ')} ({n})</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={type} onValueChange={v => setParam('type', v)}>
          <SelectTrigger size="sm" className="w-full sm:w-36" aria-label="Filter by type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="tickets">Tickets</SelectItem>
            <SelectItem value="feedback">Feedback</SelectItem>
          </SelectContent>
        </Select>

        <Select value={gym} onValueChange={v => setParam('gym', v)}>
          <SelectTrigger size="sm" className="w-full sm:w-48" aria-label="Filter by gym">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All gyms</SelectItem>
            {gymOptions.map(([id, name]) => (
              <SelectItem key={id} value={id}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={range} onValueChange={v => setParam('range', v)}>
          <SelectTrigger size="sm" className="w-full sm:w-36" aria-label="Filter by date">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7d">Last 7 days</SelectItem>
            <SelectItem value="30d">Last 30 days</SelectItem>
            <SelectItem value="all">All time</SelectItem>
          </SelectContent>
        </Select>

        {active && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <X /> Clear filters
          </Button>
        )}

        {hasResolved && (
          <Button variant="ghost" size="sm" className="sm:ml-auto" onClick={onClearResolved}>
            <Trash2 /> Clear Resolved Tickets
          </Button>
        )}
      </div>

      {loading ? (
        <div className="space-y-4">
          {[0, 1].map(i => <Skeleton key={i} className="h-40 rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center text-sm">
          {tickets.length === 0 ? 'No support tickets found.' : 'No tickets match these filters'}
        </p>
      ) : (
        filtered.map(ticket => {
          const resolved = ticket.status === 'resolved'
          return (
            <Card key={ticket.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={typeTone(ticket.type)}>{ticket.type.replace('_', ' ')}</StatusBadge>
                  <Badge variant={ticket.status === 'resolved' ? 'success' : ticket.status === 'open' ? 'warning' : 'outline'}>{ticket.status}</Badge>
                  {ticket.type === 'feedback' && ticket.rating != null && <StarRating rating={ticket.rating} />}
                </div>
                <CardTitle className={cn(resolved && 'line-through opacity-50')}>{ticket.subject}</CardTitle>
                <CardDescription>
                  From: {ticket.gyms?.name} · {new Date(ticket.created_at).toLocaleString()}
                </CardDescription>
                {ticket.status === 'open' && (
                  <CardAction>
                    <Button variant="outline" size="sm" onClick={() => onResolve(ticket)}>
                      <CheckCircle2 /> Resolve
                    </Button>
                  </CardAction>
                )}
                {resolved && (
                  <CardAction>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => onClearOne(ticket.id)}
                      aria-label="Clear ticket"
                      title="Clear ticket"
                    >
                      <X />
                    </Button>
                  </CardAction>
                )}
              </CardHeader>
              <CardContent>
                <div
                  className={cn(
                    'bg-muted/50 rounded-lg border p-4 text-sm whitespace-pre-wrap break-words',
                    resolved && 'opacity-50',
                  )}
                >
                  {ticket.message}
                </div>
              </CardContent>
            </Card>
          )
        })
      )}
    </div>
  )
}
