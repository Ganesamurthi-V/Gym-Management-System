'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { FileText, LogIn, RefreshCw, Zap, type LucideIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

type Kind = 'app_open' | 'page_view' | 'action'
type Filter = 'all' | Kind

type ActivityEvent = {
  id: string
  kind: Kind
  path: string | null
  title: string
  platform: string | null
  createdAt: string
}

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'app_open', label: 'Opens' },
  { key: 'page_view', label: 'Pages' },
  { key: 'action', label: 'Actions' },
]

const KIND_ICON: Record<Kind, LucideIcon> = { app_open: LogIn, page_view: FileText, action: Zap }
const KIND_TONE: Record<Kind, string> = {
  app_open: 'border-info/20 bg-info/10 text-info',
  page_view: 'border-success/20 bg-success/10 text-success',
  action: 'border-warning/20 bg-warning/10 text-warning',
}

async function fetchPage(gymId: string, kind: Filter, before?: string) {
  const qs = new URLSearchParams({ kind, limit: '50', ...(before ? { before } : {}) })
  const res = await fetch(`/api/gyms/${gymId}/activity?${qs}`)
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.data) throw new Error(json?.error ?? `Request failed (${res.status})`)
  return json.data as { events: ActivityEvent[]; nextBefore: string | null }
}

export default function ActivityClient({ gymId }: { gymId: string }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [events, setEvents] = useState<ActivityEvent[]>([])
  const [nextBefore, setNextBefore] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Guards against a slow response for a previous filter overwriting the current one.
  const reqId = useRef(0)

  const loadFirst = useCallback(async (f: Filter) => {
    const id = ++reqId.current
    setLoading(true)
    setError(null)
    try {
      const data = await fetchPage(gymId, f)
      if (id !== reqId.current) return
      setEvents(data.events)
      setNextBefore(data.nextBefore)
    } catch (e) {
      if (id === reqId.current) setError(e instanceof Error ? e.message : 'Could not load activity')
    } finally {
      if (id === reqId.current) setLoading(false)
    }
  }, [gymId])

  useEffect(() => { loadFirst(filter) }, [filter, loadFirst])

  async function loadMore() {
    if (!nextBefore) return
    const id = reqId.current
    setLoadingMore(true)
    try {
      const data = await fetchPage(gymId, filter, nextBefore)
      if (id !== reqId.current) return
      setEvents((prev) => {
        const seen = new Set(prev.map((e) => e.id))
        return [...prev, ...data.events.filter((e) => !seen.has(e.id))]
      })
      setNextBefore(data.nextBefore)
    } catch (e) {
      if (id === reqId.current) setError(e instanceof Error ? e.message : 'Could not load more activity')
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div className="space-y-4">
      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <TabsList>
          {FILTERS.map((f) => <TabsTrigger key={f.key} value={f.key}>{f.label}</TabsTrigger>)}
        </TabsList>
      </Tabs>

      <Card className="py-0">
        <CardContent className="px-0">
          {loading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : error && events.length === 0 ? (
            <div className="flex flex-col items-center gap-3 p-8 text-center text-sm">
              <p className="text-destructive">Could not load activity: {error}</p>
              <Button variant="outline" size="sm" onClick={() => loadFirst(filter)}>
                <RefreshCw />
                Retry
              </Button>
            </div>
          ) : events.length === 0 ? (
            <p className="text-muted-foreground p-8 text-center text-sm">No activity in the last 15 days.</p>
          ) : (
            <ul className="divide-y">
              {events.map((e) => {
                const Icon = KIND_ICON[e.kind]
                return (
                  <li key={e.id} className="flex items-start gap-3 px-4 py-3">
                    <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg border', KIND_TONE[e.kind])}>
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{e.title}</p>
                      {e.kind === 'page_view' && e.path && (
                        <p className="text-muted-foreground truncate text-xs">{e.path}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-muted-foreground text-xs">
                        {new Date(e.createdAt).toLocaleString('en-IN', {
                          dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
                        })}
                      </p>
                      {e.platform && <p className="text-muted-foreground text-xs capitalize">{e.platform}</p>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {!loading && error && events.length > 0 && (
        <p className="text-destructive text-sm">{error}</p>
      )}
      {!loading && nextBefore && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading...' : 'Load more'}
          </Button>
        </div>
      )}
    </div>
  )
}
