/**
 * GET /api/import/next-member-id
 *
 * Returns the next safe member_number to start assigning from for this gym,
 * plus the set of any explicitly-requested numbers that already exist in the DB,
 * plus any phones from the file that already exist in the DB.
 *
 * Called by the client-side import pipeline before ID assignment so it has
 * accurate DB state — the pipeline's own Supabase client is anon-keyed and
 * cannot read members due to RLS.
 *
 * Query params:
 *   requested  — comma-separated member_number integers the file wants to use
 *
 * Response:
 *   {
 *     next_id:         number    // start auto-assigning from here
 *     conflicts:       number[]  // subset of `requested` that already exist
 *   }
 */

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getGymForUser } from '@/lib/supabase/queries'
import { assertGymWritable } from '@/lib/subscriptionGuard'
import { apiLogger } from '@/lib/logger'
import { checkRateLimit } from '@/lib/rateLimit'
import { MAX_IMPORT_ROWS } from '@/lib/import/schema'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Not withAuth: the import client reads { next_id, conflicts } and { error } directly, so the
    // response shape stays. The limit is above withAuth's default because a big sheet asks once per
    // 500 numbers, and does so again on the preview and on save.
    const { allowed } = await checkRateLimit(user.id, 'IMPORT_NEXT_MEMBER_ID', 100)
    if (!allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 })
    }

    const gym = await getGymForUser(supabase, user.id)
    if (!gym) {
      return NextResponse.json({ error: 'Gym not found' }, { status: 404 })
    }

    // Reads are refused too for a lapsed or banned gym (it reveals member numbering).
    const readOnly = assertGymWritable(gym)
    if (readOnly) return readOnly

    // Parse query params
    const rawRequested = req.nextUrl.searchParams.get('requested') ?? ''
    const requestedNums = rawRequested
      .split(',')
      .slice(0, MAX_IMPORT_ROWS * 2) // bound the work a crafted query string can cause
      .map(s => parseInt(s.trim()))
      .filter(n => !isNaN(n) && n > 0 && n <= 9_999_999)

    // Run both queries in parallel
    const [maxRes, conflictRes] = await Promise.all([
      // MAX member_number — single row, fast descending index scan
      supabase
        .from('members')
        .select('member_number')
        .eq('gym_id', gym.id)
        .order('member_number', { ascending: false })
        .limit(1),

      // Which of the requested numbers already exist
      requestedNums.length > 0
        ? supabase
            .from('members')
            .select('member_number')
            .eq('gym_id', gym.id)
            .in('member_number', requestedNums)
        : Promise.resolve({ data: [] as { member_number: number }[] }),
    ])

    const maxRow = (maxRes.data ?? [])[0]
    const maxExisting = maxRow?.member_number ? parseInt(String(maxRow.member_number)) : 0
    const nextId = maxExisting + 1

    const conflicts = ((conflictRes.data ?? []) as { member_number: number }[])
      .map(r => parseInt(String(r.member_number)))
      .filter(n => !isNaN(n))

    return NextResponse.json({ next_id: nextId, conflicts })
  } catch (err) {
    apiLogger('import_next_member_id').error('next member id failed', err)
    return NextResponse.json({ error: 'Unexpected error' }, { status: 500 })
  }
}
