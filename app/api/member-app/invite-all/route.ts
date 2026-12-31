/**
 * POST /api/member-app/invite-all
 *
 * Queues a member-app invitation WhatsApp for every member of the owner's gym who has a
 * phone and has not activated yet. Nothing is sent inline: each row goes onto the throttled
 * whatsapp_send_queue (100 msgs / 5 min), so Meta never sees a burst.
 *
 * The invitation token is NOT minted here. Tokens expire after 24h and a large gym can wait
 * in the queue for hours, so the drain worker mints each one just before its send.
 *
 * No request body: the gym comes from the session, never from the client.
 */

import { withAuth, apiError, apiSuccess } from '@/lib/api/withAuth'
import { createAdminClient } from '@/lib/supabase/admin'
import { isWhatsAppEnabledForGym } from '@/lib/whatsapp/gymGate'
import { gymMayManageMemberApp, splitMemberAppEligible, MEMBER_APP_NOT_INCLUDED_MESSAGE } from '@/lib/member/memberAppAccess'
import { selectInviteTargets, type InviteCandidate } from '@/lib/whatsapp/inviteAll'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { enqueueSends, kickDrain, BATCH_SIZE, DRAIN_INTERVAL_MINUTES } from '@/lib/whatsapp/queue'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// PostgREST caps a response at 1000 rows by default, so page through the gym's members.
const PAGE_SIZE = 1000

export const POST = withAuth('MEMBER_APP_INVITE_ALL', async (_req, { gym, supabase, log }) => {
  // Writability is already enforced by withAuth; the plan comes from the gym row it loaded.
  if (!gymMayManageMemberApp(gym)) return apiError(403, 'PLAN_REQUIRED', MEMBER_APP_NOT_INCLUDED_MESSAGE)

  const admin = createAdminClient()

  if (!(await isWhatsAppEnabledForGym(gym.id, admin))) {
    return apiError(
      403,
      'WHATSAPP_DISABLED',
      'WhatsApp messages are turned off for your gym, so the invitations were not queued. Please contact GymFlow support.',
    )
  }

  const members: InviteCandidate[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('members')
      .select('id, name, phone, invitation_status')
      .eq('gym_id', gym.id)
      .order('id')
      .range(from, from + PAGE_SIZE - 1)
    if (error) {
      log.error('Failed to load members for invite-all', error)
      return apiError(500, 'FETCH_FAILED', 'Could not load your members. Please try again.')
    }
    members.push(...(data ?? []))
    if (!data || data.length < PAGE_SIZE) break
  }

  const selected = selectInviteTargets(members)
  const { skippedNoPhone, alreadyActivated } = selected

  // On a trial only the first members by join date are covered; skip the rest and say how many.
  let targets = selected.targets
  let skippedNotInPlan = 0
  try {
    const split = await splitMemberAppEligible(supabase, gym, targets.map(m => m.id))
    const covered = new Set(split.allowed)
    targets = targets.filter(m => covered.has(m.id))
    skippedNotInPlan = split.skipped
  } catch (err) {
    log.error('Trial eligibility lookup failed for invite-all', err)
    return apiError(500, 'FETCH_FAILED', 'Could not check your plan coverage. Please try again.')
  }

  // Read once who is already waiting (a repeat click), so only the rest are inserted. The unique
  // index on the queue still rejects a duplicate that slips in between.
  let waiting: Set<string>
  try {
    const rows = await fetchAllRows<{ member_id: string }>((from, to) => admin
      .from('whatsapp_send_queue')
      .select('member_id')
      .eq('gym_id', gym.id)
      .eq('template_name', 'member_app_invitation')
      .in('status', ['pending', 'sending'])
      .order('id')
      .range(from, to))
    waiting = new Set(rows.map(row => row.member_id))
  } catch (err) {
    log.error('Failed to read the invitation queue for invite-all', err)
    return apiError(500, 'FETCH_FAILED', 'Could not check the invitation queue. Please try again.')
  }

  const fresh = targets.filter(m => !waiting.has(m.id))
  const results = await enqueueSends(admin, fresh.map(m => ({
    gymId: gym.id,
    memberId: m.id,
    templateName: 'member_app_invitation' as const,
    context: { phone: m.phone as string, gymName: gym.name, memberName: m.name, gymId: gym.id },
    cycleKey: `member_app_invitation:${m.id}`,
    logRowId: null,
  })))
  const queued = results.filter(Boolean).length
  const alreadyQueued = targets.length - queued

  if (queued > 0) await kickDrain().catch(() => {})

  // The queue drains one batch per interval.
  const estimatedMinutes = Math.ceil(queued / BATCH_SIZE) * DRAIN_INTERVAL_MINUTES

  return apiSuccess({
    queued,
    skippedNoPhone,
    skippedNotInPlan,
    alreadyActivated,
    alreadyQueued,
    estimatedMinutes,
  })
}, { rateLimit: 3 })
