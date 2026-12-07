import { NextRequest } from 'next/server'
import type { DueApproveResult } from '@/types/renewal'
import { withAuth, apiError, apiSuccess, isValidUUID } from '@/lib/api/withAuth'
import { todayIST } from '@/lib/utils'
import { isIsoDate } from '@/app/api/_guard'
import { renewalEndDate } from '@/lib/renewal/dates'
import { approveRenewalSchema, isStartDateInWindow } from '@/lib/renewal/validate'
import { runAfterApproval } from '@/lib/renewal/afterApproval'

export const dynamic = 'force-dynamic'

/**
 * POST /api/renewal-requests/[id]/approve   body: { start_date?: 'YYYY-MM-DD' }
 * The plan, amount and member come from the request row inside approve_member_renewal_request.
 */
export const POST = withAuth('RENEWAL_REQUEST_APPROVE', async (req: NextRequest, { gym, supabase, log }) => {
  const id = req.nextUrl.pathname.split('/').at(-2) ?? ''
  if (!isValidUUID(id)) return apiError(400, 'NOT_FOUND', 'Invalid request id')

  let body: unknown = {}
  try { body = await req.json() } catch { /* empty body is fine */ }
  const parsed = approveRenewalSchema.safeParse(body ?? {})
  if (!parsed.success || (parsed.data.start_date && !isIsoDate(parsed.data.start_date))) {
    return apiError(400, 'BAD_REQUEST', 'start_date must be a valid YYYY-MM-DD date')
  }

  // Read through RLS: only this owner's gym rows are visible.
  const { data: request, error: readError } = await supabase
    .from('member_renewal_requests')
    .select('id, member_id, request_type, months, plan_name, duration, status')
    .eq('id', id)
    .eq('gym_id', gym.id)
    .maybeSingle()
  if (readError) {
    log.error('Renewal request read failed', readError)
    return apiError(500, 'SERVER_ERROR', 'Could not load the request.')
  }
  if (!request) return apiError(404, 'NOT_FOUND', 'Request not found')
  if (request.status !== 'pending') return apiError(409, 'NOT_PENDING', 'This request was already reviewed.')

  if (request.request_type === 'due') {
    // Same effect as the owner's Collect action, done atomically in the database.
    const { data: result, error: dueError } = await supabase.rpc('approve_member_due_payment_request', { p_request_id: id })
    if (dueError || !result) {
      if (dueError?.message === 'NOT_PENDING') return apiError(409, 'NOT_PENDING', 'This request was already reviewed.')
      if (dueError?.message === 'NOTHING_DUE') return apiError(409, 'NOTHING_DUE', 'This member has no pending amount.')
      if (dueError?.message === 'NOT_FOUND') return apiError(404, 'NOT_FOUND', 'Request not found')
      log.error('Approve due payment failed', dueError)
      return apiError(500, 'SERVER_ERROR', 'Could not approve the request. Please try again.')
    }
    await runAfterApproval({
      kind: 'due', db: supabase, gymId: gym.id, gymName: gym.name ?? '', memberId: request.member_id,
      pushRef: `${id}-approved`, log,
    })
    return apiSuccess(result as DueApproveResult)
  }

  if (parsed.data.start_date && !isStartDateInWindow(parsed.data.start_date, todayIST())) {
    return apiError(400, 'BAD_REQUEST', 'start_date must be within 30 days before and 365 days after today')
  }

  // Without an owner override the dates are computed inside the function, under the same member-row
  // lock apply_razorpay_payment takes; reading the latest end date here (unlocked) let an online payment
  // landing at the same moment chain off the same date and overlap.
  const override = parsed.data.start_date ?? null
  const { data: membershipId, error } = await supabase.rpc('approve_member_renewal_request', {
    p_request_id: id,
    p_start_date: override,
    p_end_date: override ? renewalEndDate(override, request.months as number) : null,
  })
  if (error || !membershipId) {
    if (error?.message === 'NOT_PENDING') return apiError(409, 'NOT_PENDING', 'This request was already reviewed.')
    if (error?.message === 'NOT_FOUND') return apiError(404, 'NOT_FOUND', 'Request not found')
    log.error('Approve renewal failed', error)
    return apiError(500, 'SERVER_ERROR', 'Could not approve the request. Please try again.')
  }

  // Best effort from here: the membership is saved, so nothing below may fail the response.
  const { data: created, error: createdError } = await supabase
    .from('memberships')
    .select('start_date, end_date')
    .eq('id', membershipId)
    .eq('gym_id', gym.id)
    .maybeSingle()
  if (createdError || !created) {
    log.error('Approved membership read failed', createdError)
    return apiSuccess({ membershipId, startDate: null, endDate: null })
  }
  const { start_date: startDate, end_date: endDate } = created as { start_date: string; end_date: string }

  // The plan this renewal follows: the latest other membership ending on or before the new one. The
  // end_date bound skips a plan an online payment chained after this one a moment later.
  const { data: previous, error: previousError } = await supabase
    .from('memberships')
    .select('end_date')
    .eq('member_id', request.member_id)
    .eq('gym_id', gym.id)
    .neq('id', membershipId)
    .lte('end_date', endDate)
    .order('end_date', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (previousError) log.error('Previous membership read failed', previousError)
  const previousEndDate = (previous?.end_date as string | undefined) ?? null

  await runAfterApproval({
    kind: 'renewal', db: supabase, gymId: gym.id, gymName: gym.name ?? '', memberId: request.member_id,
    pushRef: `${id}-approved`, log, endDate, previousEndDate,
    // A custom-length plan is shown by the owner's own name, not the word "custom".
    plan: (request.duration === 'custom' ? request.plan_name : request.duration) as string,
  })

  return apiSuccess({ membershipId, startDate, endDate })
}, { rateLimit: 30 })
