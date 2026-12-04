'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle, Bell, BellOff, CheckCheck, CreditCard, Home, LifeBuoy, Mail, RefreshCw, Star, Trash2,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'

import { PageToolbar } from '@/components/dashboard/page-toolbar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from '../gyms/[gymId]/_components/ConfirmDialog'

type NotificationType = 'ticket' | 'feedback' | 'payment_request' | 'new_gym' | 'email' | 'alert'

type AdminNotification = {
  id: string
  type: NotificationType
  gym_id: string | null
  title: string
  body: string
  entity_id: string | null
  is_read: boolean
  created_at: string
}

const TYPE_ICON: Record<NotificationType, LucideIcon> = {
  ticket: LifeBuoy, feedback: Star, payment_request: CreditCard, new_gym: Home, email: Mail, alert: AlertTriangle,
}

const TYPE_TONE: Record<NotificationType, string> = {
  ticket: 'border-warning/20 bg-warning/10 text-warning',
  feedback: 'border-warning/20 bg-warning/10 text-warning',
  payment_request: 'border-success/20 bg-success/10 text-success',
  new_gym: 'border-info/20 bg-info/10 text-info',
  email: 'border-info/20 bg-info/10 text-info',
  alert: 'border-destructive/20 bg-destructive/10 text-destructive',
}

async function send(method: 'PATCH' | 'DELETE', body: { id: string } | { all: true }) {
  const res = await fetch('/api/notifications', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const json = await res.json().catch(() => null)
    throw new Error(json?.error ?? `Request failed (${res.status})`)
  }
}

export default function NotificationsClient() {
  const [items, setItems] = useState<AdminNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/notifications')
      const json = await res.json().catch(() => null)
      if (!res.ok || !Array.isArray(json?.notifications)) throw new Error(json?.error ?? `Request failed (${res.status})`)
      setItems(json.notifications)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load notifications')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const unread = items.filter((n) => !n.is_read).length

  async function markRead(n: AdminNotification) {
    if (n.is_read) return
    try {
      await send('PATCH', { id: n.id })
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not mark as read')
    }
  }

  async function markAll() {
    try {
      await send('PATCH', { all: true })
      setItems((prev) => prev.map((x) => ({ ...x, is_read: true })))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not mark all as read')
    }
  }

  async function remove(n: AdminNotification) {
    try {
      await send('DELETE', { id: n.id })
      setItems((prev) => prev.filter((x) => x.id !== n.id))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete')
    }
  }

  async function removeAll() {
    try {
      await send('DELETE', { all: true })
      setItems([])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete all')
    }
  }

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <PageToolbar title="Notifications" description="Tickets, payment requests, new gyms and alerts">
        {unread > 0 && <Badge variant="outline">{unread} unread</Badge>}
        <Button variant="outline" size="sm" onClick={markAll} disabled={loading || unread === 0}>
          <CheckCheck />
          Mark all read
        </Button>
        <ConfirmDialog
          trigger={
            <Button variant="outline" size="sm" disabled={loading || items.length === 0}>
              <Trash2 />
              Delete all
            </Button>
          }
          title="Delete all notifications?"
          description="This clears the whole feed. The tickets, requests and gyms they point to are not affected."
          confirmLabel="Delete all"
          onConfirm={removeAll}
        />
      </PageToolbar>

      <Card className="py-0">
        <CardContent className="px-0">
          {loading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 p-8 text-center text-sm">
              <p className="text-destructive">Could not load notifications: {error}</p>
              <Button variant="outline" size="sm" onClick={load}>
                <RefreshCw />
                Retry
              </Button>
            </div>
          ) : items.length === 0 ? (
            <div className="text-muted-foreground flex flex-col items-center gap-2 p-10 text-sm">
              <BellOff className="size-8" />
              No notifications
            </div>
          ) : (
            <ul className="divide-y">
              {items.map((n) => {
                const Icon = TYPE_ICON[n.type] ?? Bell
                const content = (
                  <>
                    <p className={cn('text-sm', !n.is_read && 'font-semibold')}>{n.title}</p>
                    {n.body && <p className="text-muted-foreground line-clamp-2 text-xs break-words">{n.body}</p>}
                    <p className="text-muted-foreground mt-1 text-xs">
                      {new Date(n.created_at).toLocaleString('en-IN', {
                        dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
                      })}
                    </p>
                  </>
                )
                return (
                  <li key={n.id} className={cn('flex items-start gap-3 px-4 py-3', !n.is_read && 'bg-muted/40')}>
                    <span
                      className={cn(
                        'flex size-9 shrink-0 items-center justify-center rounded-lg border',
                        TYPE_TONE[n.type] ?? 'text-muted-foreground',
                      )}
                    >
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      {n.gym_id ? (
                        <Link href={`/gyms/${n.gym_id}`} onClick={() => markRead(n)} className="block hover:underline">
                          {content}
                        </Link>
                      ) : (
                        content
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {!n.is_read && (
                        <Button variant="ghost" size="icon" onClick={() => markRead(n)} aria-label="Mark as read" title="Mark as read">
                          <CheckCheck />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive"
                        onClick={() => remove(n)}
                        aria-label="Delete notification"
                        title="Delete"
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
