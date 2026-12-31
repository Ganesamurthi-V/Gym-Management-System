/**
 * /api/programs/assignments
 *
 * GET  ?programId=<uuid>          → list assigned member IDs
 * POST { programId, memberIds, mode }  → assign members
 *   mode: 'specific' | 'all'
 *   memberIds: string[] (ignored when mode='all')
 * DELETE { programId, memberIds }  → unassign specific members
 */

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAuthUser, getGym, getGymCore } from '@/lib/dal'
import { checkRateLimit, ROUTE_LIMITS } from '@/lib/rateLimit'
import { apiLogger } from '@/lib/logger'
import { passesCsrf } from '@/app/api/_guard'
import { recordOwnerAction } from '@/lib/activity/record'
import { assertGymWritable } from '@/lib/subscriptionGuard'
import { fetchAllRows } from '@/lib/supabase/fetch-all'

const log = apiLogger('PROGRAM_ASSIGNMENTS')
// "Select all" in the dialog sends every member of the gym, so this is only a bound on abuse.
const MAX_MEMBER_IDS = 20_000

/** Valid, de-duplicated, bounded member id list; null when malformed. */
function parseMemberIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MEMBER_IDS) return null
  if (!raw.every((v) => typeof v === 'string' && UUID_RE.test(v))) return null
  return [...new Set(raw as string[])]
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Ids in `.in()` travel in the URL, so they are sent 100 per request, 5 requests at a time.
 * Stops after the first round with an error.
 */
async function byIdGroups<T>(ids: string[], query: (group: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = []
  for (let from = 0; from < ids.length; from += 500) {
    const round = []
    for (let i = from; i < Math.min(from + 500, ids.length); i += 100) round.push(query(ids.slice(i, i + 100)))
    for (const { data, error } of await Promise.all(round)) {
      if (error) return { rows, error }
      rows.push(...(data ?? []))
    }
  }
  return { rows, error: null }
}

// ─── GET: list current assignments ───────────────────────────────────────────

export async function GET(req: NextRequest) {
  const programId = req.nextUrl.searchParams.get('programId')
  if (!programId || !UUID_RE.test(programId)) {
    return NextResponse.json({ error: 'Missing or invalid programId' }, { status: 400 })
  }

  const { user } = await getAuthUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { gym } = await getGym(user.id)
  if (!gym) return NextResponse.json({ error: 'No gym found' }, { status: 404 })

  // Reads are refused too for a lapsed or banned gym; getGym omits the subscription columns.
  const { gym: core } = await getGymCore(user.id)
  const readOnly = assertGymWritable(core)
  if (readOnly) return readOnly

  const supabase = await createClient()

  let data: { member_id: string }[]
  try {
    data = await fetchAllRows((from, to) => supabase
      .from('program_assignments')
      .select('member_id')
      .eq('program_id', programId)
      .eq('gym_id', gym.id)
      .order('assigned_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to))
  } catch (error) {
    log.error('Assignment list failed', error)
    return NextResponse.json({ error: 'Could not load assignments' }, { status: 500 })
  }

  return NextResponse.json({
    programId,
    memberIds: data.map((r) => r.member_id),
  })
}

// ─── POST: assign members ────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  if (!passesCsrf(req)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let body: { programId?: string; memberIds?: unknown; mode?: 'specific' | 'all' }
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { programId, mode } = body

  if (!programId || typeof programId !== 'string' || !UUID_RE.test(programId)) {
    return NextResponse.json({ error: 'Missing or invalid programId' }, { status: 400 })
  }
  const memberIds = mode === 'all' ? [] : parseMemberIds(body.memberIds)
  if (mode !== 'all' && !memberIds) {
    return NextResponse.json({ error: `memberIds must be 1-${MAX_MEMBER_IDS} valid member ids when mode is not "all"` }, { status: 400 })
  }

  const { user } = await getAuthUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { allowed } = await checkRateLimit(user.id, 'program_assignments', ROUTE_LIMITS.DEFAULT)
  if (!allowed) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const { gym } = await getGym(user.id)
  if (!gym) return NextResponse.json({ error: 'No gym found' }, { status: 404 })

  // getGym omits the subscription columns; getGymCore is the same cached, never-stale row.
  const { gym: core } = await getGymCore(user.id)
  const readOnly = assertGymWritable(core)
  if (readOnly) return readOnly

  const supabase = await createClient()

  // Verify the program belongs to this gym
  const { data: program } = await supabase
    .from('workout_programs')
    .select('id')
    .eq('id', programId)
    .eq('gym_id', gym.id)
    .maybeSingle()

  if (!program) {
    return NextResponse.json({ error: 'Program not found in your gym' }, { status: 404 })
  }

  // Resolve target member IDs
  let targetIds: string[]

  if (mode === 'all') {
    let allMembers: { id: string }[]
    try {
      allMembers = await fetchAllRows((from, to) => supabase
        .from('members')
        .select('id')
        .eq('gym_id', gym.id)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to))
    } catch {
      return NextResponse.json({ error: 'Failed to fetch members' }, { status: 500 })
    }
    targetIds = allMembers.map((m) => m.id)
  } else {
    // Verify all provided IDs belong to this gym
    const { rows: verified, error: vErr } = await byIdGroups<{ id: string }>(memberIds!, (group) => supabase
      .from('members')
      .select('id')
      .eq('gym_id', gym.id)
      .in('id', group))

    if (vErr) {
      return NextResponse.json({ error: 'Failed to verify members' }, { status: 500 })
    }
    targetIds = verified.map((m) => m.id)

    if (targetIds.length === 0) {
      return NextResponse.json({ error: 'No valid members found' }, { status: 400 })
    }
  }

  // Upsert assignments (ON CONFLICT DO NOTHING via the unique constraint)
  const rows = targetIds.map((memberId) => ({
    gym_id: gym.id,
    program_id: programId,
    member_id: memberId,
    assigned_by: user.id,
  }))

  // Supabase JS doesn't support ON CONFLICT DO NOTHING directly with insert,
  // so we use upsert with ignoreDuplicates.
  // A failure part-way leaves earlier batches saved. Repeating is safe (duplicates are ignored) and the
  // dialog reloads the true list after a failure.
  for (let i = 0; i < rows.length; i += 500) {
    const { error: insertErr } = await supabase
      .from('program_assignments')
      .upsert(rows.slice(i, i + 500), { onConflict: 'program_id,member_id', ignoreDuplicates: true })

    if (insertErr) {
      log.error('Assignment insert failed', insertErr)
      return NextResponse.json({ error: 'Could not assign the program' }, { status: 500 })
    }
  }

  recordOwnerAction(supabase, req, 'PROGRAMS_ASSIGN')
  return NextResponse.json({
    success: true,
    assigned: targetIds.length,
    message: mode === 'all'
      ? `Program assigned to all ${targetIds.length} members`
      : `Program assigned to ${targetIds.length} member${targetIds.length === 1 ? '' : 's'}`,
  })
}

// ─── DELETE: unassign members ────────────────────────────────────────────────

export async function DELETE(req: NextRequest) {
  if (!passesCsrf(req)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let body: { programId?: string; memberIds?: unknown }
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { programId } = body

  if (!programId || typeof programId !== 'string' || !UUID_RE.test(programId)) {
    return NextResponse.json({ error: 'Missing or invalid programId' }, { status: 400 })
  }
  const memberIds = parseMemberIds(body.memberIds)
  if (!memberIds) {
    return NextResponse.json({ error: `memberIds must be 1-${MAX_MEMBER_IDS} valid member ids` }, { status: 400 })
  }

  const { user } = await getAuthUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { allowed } = await checkRateLimit(user.id, 'program_assignments', ROUTE_LIMITS.DEFAULT)
  if (!allowed) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const { gym } = await getGym(user.id)
  if (!gym) return NextResponse.json({ error: 'No gym found' }, { status: 404 })

  // getGym omits the subscription columns; getGymCore is the same cached, never-stale row.
  const { gym: core } = await getGymCore(user.id)
  const readOnly = assertGymWritable(core)
  if (readOnly) return readOnly

  const supabase = await createClient()

  // A failure part-way leaves some removed. Repeating is safe (delete is idempotent) and the dialog
  // reloads the true list after a failure.
  const { error } = await byIdGroups<never>(memberIds, (group) => supabase
    .from('program_assignments')
    .delete()
    .eq('program_id', programId)
    .eq('gym_id', gym.id)
    .in('member_id', group))

  if (error) {
    log.error('Assignment delete failed', error)
    return NextResponse.json({ error: 'Could not unassign members' }, { status: 500 })
  }

  recordOwnerAction(supabase, req, 'PROGRAMS_UNASSIGN')
  return NextResponse.json({
    success: true,
    removed: memberIds.length,
    message: `${memberIds.length} member${memberIds.length === 1 ? '' : 's'} unassigned`,
  })
}
