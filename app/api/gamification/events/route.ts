import { z } from 'zod'
import { withAuth, apiError, apiSuccess } from '@/lib/api/withAuth'
import { handleSupabaseError } from '@/app/api/_guard'
import { EVENT_LIMITS } from '@/lib/gamification/constants'
import { createEventSchema } from '@/lib/gamification/events'
import { publishPushJob } from '@/lib/push/publish'
import { PUSH_COPY } from '@/lib/push/payload'
import { todayIST } from '@/lib/utils'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { GYM_EVENT_COLUMNS, mapGymEventRow, type GymEventRow } from '@/lib/gamification/mapEvents'

export const dynamic = 'force-dynamic'

/**
 * GET /api/gamification/events
 * Owner: every event of the gym (newest first) with completion counts.
 * `gym` comes from the session, never from the request.
 */
export const GET = withAuth('GAMIFICATION_EVENTS_GET', async (_req, { gym, supabase }) => {
  // fetchAllRows throws only the message; the reply needs the query error itself.
  const failure: { error?: Parameters<typeof handleSupabaseError>[0] } = {}
  const [eventsRes, completions] = await Promise.all([
    supabase
      .from('gym_events')
      .select(GYM_EVENT_COLUMNS)
      .eq('gym_id', gym.id)
      .order('created_at', { ascending: false }),
    fetchAllRows<{ event_id: string; reward_text: string | null; reward_given_at: string | null }>(async (from, to) => {
      const page = await supabase
        .from('gym_event_completions')
        .select('event_id, reward_text, reward_given_at')
        .eq('gym_id', gym.id)
        .order('completed_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
      if (page.error) failure.error = page.error
      return page
    }).catch((err) => {
      if (!failure.error) throw err
      return []
    }),
  ])

  if (eventsRes.error) return handleSupabaseError(eventsRes.error)
  if (failure.error) return handleSupabaseError(failure.error)

  // Counted here (not a SQL group-by) because PostgREST has no cheap grouped
  // count; every completion is read, a page at a time.
  const counts = new Map<string, { completed: number; pendingRewards: number }>()
  for (const c of completions) {
    const entry = counts.get(c.event_id) ?? { completed: 0, pendingRewards: 0 }
    entry.completed++
    if (c.reward_text && !c.reward_given_at) entry.pendingRewards++
    counts.set(c.event_id, entry)
  }

  const events = ((eventsRes.data ?? []) as unknown as GymEventRow[]).map(row => ({
    ...mapGymEventRow(row),
    completionCount: counts.get(row.id)?.completed ?? 0,
    pendingRewardCount: counts.get(row.id)?.pendingRewards ?? 0,
  }))

  return apiSuccess({ events })
})

/**
 * POST /api/gamification/events
 * Creates an event, then evaluates every member so a back-dated window awards
 * immediately.
 */
export const POST = withAuth('GAMIFICATION_EVENTS_POST', async (req, { gym, supabase, log }) => {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError(400, 'BAD_REQUEST', 'Invalid JSON body')
  }

  // `newId` is the client's id for this new event, the same on every retry of it. Taken off before the
  // schema, which is strict.
  const { newId: sent, ...fields } = (body ?? {}) as Record<string, unknown>
  const sentId = z.string().uuid().safeParse(sent)
  const newId = sentId.success ? sentId.data : null

  const parsed = createEventSchema.safeParse(fields)
  if (!parsed.success) {
    return apiError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid event')
  }
  const v = parsed.data

  if (v.isActive) {
    const { count, error: countError } = await supabase
      .from('gym_events')
      .select('id', { count: 'exact', head: true })
      .eq('gym_id', gym.id)
      .eq('is_active', true)
    if (countError) return handleSupabaseError(countError)
    if ((count ?? 0) >= EVENT_LIMITS.maxActiveEvents) {
      return apiError(409, 'EVENT_LIMIT', `You can have at most ${EVENT_LIMITS.maxActiveEvents} active events`)
    }
  }

  const row = {
      gym_id: gym.id,
      title: v.title,
      description: v.description,
      goal_type: v.goalType,
      goal_target: v.goalTarget,
      min_session_minutes: v.minSessionMinutes,
      session_filter: v.sessionFilter,
      start_date: v.startDate,
      end_date: v.endDate,
      reward_xp: v.rewardXp,
      reward_text: v.rewardText,
      is_active: v.isActive,
  }
  let { data, error } = await supabase
    .from('gym_events')
    .insert({ ...row, id: newId ?? undefined })
    .select(GYM_EVENT_COLUMNS)
    .single()

  // A retry after a lost reply: the first attempt created it, so save what was sent now. Once members
  // have completed it the goal is locked, exactly as in PATCH.
  const retried = Boolean(newId) && error?.code === '23505'
  if (retried) {
    const { count, error: countError } = await supabase
      .from('gym_event_completions')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', newId!)
      .eq('gym_id', gym.id)
    if (countError) return handleSupabaseError(countError)
    const { goal_type, goal_target, min_session_minutes, session_filter, start_date, ...unlocked } = row
    ;({ data, error } = await supabase
      .from('gym_events')
      .update(count ? unlocked : row)
      .eq('id', newId!)
      .eq('gym_id', gym.id)
      .select(GYM_EVENT_COLUMNS)
      .single())
  }

  if (error) {
    // The DB trigger enforces the limit too (race between two creates).
    if (error.code === '23514' && /at most 20/.test(error.message)) {
      return apiError(409, 'EVENT_LIMIT', `You can have at most ${EVENT_LIMITS.maxActiveEvents} active events`)
    }
    return handleSupabaseError(error)
  }

  const event = mapGymEventRow(data as unknown as GymEventRow)

  // The event exists either way; a failed evaluation is repaired by the next
  // attendance write or an edit, so it must not turn a successful create into an error.
  let newCompletions = 0
  if (event.isActive) {
    const { data: n, error: evalError } = await supabase.rpc('evaluate_gym_events', { p_event_id: event.id })
    if (evalError) log.error('evaluate_gym_events failed after create', evalError)
    else newCompletions = typeof n === 'number' ? n : 0

    // Tell members about a challenge they can still join. Best effort and not awaited: a push problem must never
    // fail or slow the owner's save. gym.id is the session's gym.
    if (!retried && event.endDate >= todayIST()) {
      void publishPushJob({
        gymId: gym.id, kind: 'challenge', ref: event.id, tag: `challenge-${event.id}`,
        body: PUSH_COPY.challenge(event.title, event.endDate), url: '/m/rewards',
      }).catch(err => log.error('Challenge push publish failed', err))
    }
  }

  return apiSuccess({ event, newCompletions }, 201)
})
