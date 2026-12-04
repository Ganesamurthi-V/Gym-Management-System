'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Archive, Inbox, Loader2, PenSquare, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { PageToolbar } from '@/components/dashboard/page-toolbar'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { emailApi, errMessage, shortDate, type EmailThread, type EmailThreadStatus, type EmailThreadsResponse } from '@/components/inbox/api'
import { ConfirmButton } from '@/components/inbox/confirm-button'
import { SenderAvatar } from '@/components/inbox/sender-avatar'
import { cn } from '@/lib/utils'

export default function InboxPage() {
  const [status, setStatus] = useState<EmailThreadStatus>('open')
  const [threads, setThreads] = useState<EmailThread[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [unreadTotal, setUnreadTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Switching tabs quickly must not let the slower, older list land on the newer tab.
  const ticket = useRef(0)

  const load = useCallback(async (s: EmailThreadStatus) => {
    const mine = ++ticket.current
    setLoading(true)
    try {
      const res = await emailApi<EmailThreadsResponse>(`/api/email/threads?status=${s}`)
      if (mine !== ticket.current) return
      setThreads(res.threads)
      setCursor(res.nextCursor)
      setUnreadTotal(res.unreadTotal)
      setError(null)
    } catch (e) {
      if (mine === ticket.current) setError(errMessage(e, 'Failed to load inbox'))
    } finally {
      if (mine === ticket.current) setLoading(false)
    }
  }, [])

  useEffect(() => { load(status) }, [status, load])

  async function loadMore() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const res = await emailApi<EmailThreadsResponse>(`/api/email/threads?status=${status}&cursor=${encodeURIComponent(cursor)}`)
      setThreads(prev => [...prev, ...res.threads])
      setCursor(res.nextCursor)
    } catch (e) {
      toast.error(`Could not load more: ${errMessage(e, 'Please try again.')}`)
    } finally {
      setLoadingMore(false)
    }
  }

  async function deleteAll() {
    try {
      await emailApi(`/api/email/threads?status=${status}`, { method: 'DELETE' })
      toast.success('Conversations deleted')
    } catch (e) {
      toast.error(`Could not delete: ${errMessage(e, 'Please try again.')}`)
    }
    load(status)
  }

  return (
    <div className="space-y-4">
      <PageToolbar title="Inbox" description="Mail sent to the support address. Reply, archive or start a new email.">
        <Button variant="outline" size="sm" onClick={() => load(status)} disabled={loading}>
          <RefreshCw className={cn(loading && 'animate-spin')} /> Refresh
        </Button>
        <Button size="sm" asChild>
          <Link href="/inbox/compose">
            <PenSquare /> Compose
          </Link>
        </Button>
      </PageToolbar>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={status} onValueChange={v => setStatus(v === 'archived' ? 'archived' : 'open')}>
          <TabsList>
            <TabsTrigger value="open">
              <Inbox /> Inbox
              {unreadTotal > 0 && <Badge className="h-4 min-w-4 px-1 text-[10px]">{unreadTotal}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="archived">
              <Archive /> Archived
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {threads.length > 0 && !error && (
          <ConfirmButton
            trigger={
              <Button variant="ghost" size="sm" className="text-destructive">
                <Trash2 /> Delete all
              </Button>
            }
            title={`Delete all in ${status === 'open' ? 'Inbox' : 'Archived'}?`}
            description="Every conversation in this list is deleted for good, with its messages. It cannot be undone."
            confirmLabel="Delete all"
            onConfirm={deleteAll}
          />
        )}
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load the inbox</AlertTitle>
          <AlertDescription>
            {error}
            <Button variant="outline" size="sm" className="mt-2" onClick={() => load(status)}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      ) : loading && threads.length === 0 ? (
        <Card className="gap-0 py-0">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 border-b px-4 py-3 last:border-b-0">
              <Skeleton className="size-9 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            </div>
          ))}
        </Card>
      ) : threads.length === 0 ? (
        <div className="text-muted-foreground flex flex-col items-center gap-2 py-16 text-center">
          {status === 'open' ? <Inbox className="size-8" /> : <Archive className="size-8" />}
          <p className="text-foreground font-semibold">{status === 'open' ? 'No emails yet' : 'Nothing archived'}</p>
          <p className="max-w-sm text-sm">
            {status === 'open'
              ? 'Mail sent to the support address appears here, and you can reply from here.'
              : 'Archived conversations are kept here. A new message from the sender brings one back.'}
          </p>
        </div>
      ) : (
        <>
          <Card className="gap-0 overflow-hidden py-0">
            {threads.map(t => {
              const name = t.counterparty_name || t.counterparty_email
              const unread = t.unread_count > 0
              return (
                <Link
                  key={t.id}
                  href={`/inbox/${t.id}`}
                  className="hover:bg-muted/50 flex items-start gap-3 border-b px-4 py-3 last:border-b-0"
                >
                  <SenderAvatar name={name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={cn('truncate', unread ? 'font-bold' : 'font-medium')}>{name}</span>
                      {t.gyms?.name && (
                        <Badge variant="outline" className="hidden max-w-40 truncate sm:inline-flex">{t.gyms.name}</Badge>
                      )}
                      <span className={cn('ml-auto shrink-0 text-xs', unread ? 'text-foreground font-semibold' : 'text-muted-foreground')}>
                        {shortDate(t.last_message_at)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cn('truncate text-sm', unread ? 'font-semibold' : 'text-muted-foreground')}>{t.subject}</span>
                      {unread && <Badge className="ml-auto h-4 min-w-4 shrink-0 px-1 text-[10px]">{t.unread_count}</Badge>}
                    </div>
                    {t.snippet && (
                      <p className="text-muted-foreground truncate text-xs">
                        {t.last_direction === 'outbound' && 'You: '}
                        {t.snippet}
                      </p>
                    )}
                  </div>
                </Link>
              )
            })}
          </Card>
          {cursor && (
            <div className="flex justify-center">
              <Button variant="outline" size="sm" onClick={loadMore} disabled={loadingMore}>
                {loadingMore && <Loader2 className="animate-spin" />} Load more
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
