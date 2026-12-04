import Link from 'next/link'
import { Activity, ChevronRight } from 'lucide-react'
import { createAdminClient } from '@/lib/supabase-admin'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

const DAY_MS = 86_400_000

// Server component: queries the table directly, the same way the detail page loads the gym,
// rather than HTTP-calling /api/gyms/[gymId]/activity from the server. Same filters as that route.
export default async function OwnerActivityCard({ gymId }: { gymId: string }) {
  const supabase = createAdminClient()
  const opens = () =>
    supabase.from('owner_activity_events').select('id', { count: 'exact', head: true })
      .eq('gym_id', gymId).eq('kind', 'app_open')

  const [list, c7, c15] = await Promise.all([
    supabase.from('owner_activity_events').select('id, created_at, platform')
      .eq('gym_id', gymId).eq('kind', 'app_open')
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .limit(3),
    opens().gte('created_at', new Date(Date.now() - 7 * DAY_MS).toISOString()),
    opens().gte('created_at', new Date(Date.now() - 15 * DAY_MS).toISOString()),
  ])
  const failed = list.error ?? c7.error ?? c15.error
  const events = list.data ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity className="size-4" />
          Owner Activity
        </CardTitle>
        <CardAction>
          <Button variant="ghost" size="sm" asChild>
            <Link href={`/gyms/${gymId}/activity`}>
              View all
              <ChevronRight />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {failed ? (
          <p className="text-destructive">Could not load activity: {failed.message}</p>
        ) : (
          <>
            <p>
              Opened the app {c7.count ?? 0} {c7.count === 1 ? 'time' : 'times'} in the last 7 days,{' '}
              {c15.count ?? 0} in the last 15 days
            </p>
            {events.length === 0 ? (
              <p className="text-muted-foreground">No app opens recorded yet.</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {events.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span>
                      {new Date(e.created_at).toLocaleString('en-IN', {
                        dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
                      })}
                    </span>
                    {e.platform && <span className="text-muted-foreground text-xs capitalize">{e.platform}</span>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
