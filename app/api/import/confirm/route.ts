import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { checkRateLimit } from '@/lib/rateLimit'
import { getGymForUser } from '@/lib/supabase/queries'
import { mapSupabaseError } from '@/lib/utils/errorMapper'
import { deleteCache } from '@/lib/cache'
import { cacheKeys } from '@/lib/cache-keys'
import { normalizePhoneForImport } from '@/lib/import/normalizers'
import { importConfirmSchema, MAX_CONFIRM_BODY_BYTES, MAX_IMPORT_ROWS } from '@/lib/import/schema'
import { apiLogger } from '@/lib/logger'
import { reportAlertInBackground } from '@/lib/monitoring/alert'
import { todayIST } from '@/lib/utils'
import { monthsForPlan, parseStartDate, resolveImportedMembership } from '@/lib/import/membershipDates'
import { importRowsToTake, PLAN_MEMBER_LIMIT } from '@/lib/subscription-utils'
import { passesCsrfCheck } from '@/lib/api/withAuth'
import { recordOwnerAction } from '@/lib/activity/record'
import { applyGymPlans, gymPlansFromOnboarding } from '@/lib/import/gymPlans'
import { assertGymWritable } from '@/lib/subscriptionGuard'
import { syncMembersToDevices } from '@/lib/devices/commands'
import { claimIdempotencyKey } from '@/lib/api/idempotency'
import { personKey, repeatedRows } from '@/lib/import/existing'
import { loadMemberKeys } from '@/lib/import/existing-members'

const GENERIC_DB_MESSAGE = 'The import could not be saved. Please try again.'
const PLAN_LIMIT_MESSAGE = `Your plan allows ${PLAN_MEMBER_LIMIT} members, and your gym has reached that limit. Upgrade to a paid plan to import more members.`

const planLimitResponse = () => NextResponse.json(
  { success: false, error: { code: 'PLAN_MEMBER_LIMIT', message: PLAN_LIMIT_MESSAGE } },
  { status: 403 },
)

// mapSupabaseError falls back to the raw database message; never send that to the browser.
function safeMapped(err: { code: string; message: string }) {
  const mapped = mapSupabaseError(err)
  return mapped.code === 'DATABASE_ERROR' ? { ...mapped, message: GENERIC_DB_MESSAGE } : mapped
}

// Two bulk inserts plus cache invalidation for up to 500 members. Without this the
// host's default limit (10 s on some plans) cut larger imports off mid-request and
// answered with an HTML error page instead of JSON.
export const maxDuration = 60

export async function POST(req: NextRequest) {
  const startTime = Date.now()
  const log = apiLogger('import_confirm')
  // Set once the gym is resolved so failure alerts can name it (no member data is ever included).
  let alertGymId: string | undefined
  const alertFailure = (step: string) => reportAlertInBackground({
    key: 'import:confirm_failed', severity: 'critical', title: 'Member import failed',
    body: `gymId=${alertGymId ?? 'unknown'} step=${step}`, gymId: alertGymId ?? null,
  })
  // Not wrapped in withAuth, and the body is read as text without a Content-Type check, so a
  // cross-site text/plain form could carry JSON here. Apply the same CSRF check as withAuth.
  if (!passesCsrfCheck(req)) {
    return NextResponse.json({ success: false, error: { code: 'FORBIDDEN', message: 'Forbidden' } }, { status: 403 })
  }
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }, { status: 401 })
    }

    // A big list is sent as one request per 500 rows, one after another, so 5 a minute refused the sixth.
    const { allowed } = await checkRateLimit(user.id, '/api/import/confirm', 20)
    if (!allowed) {
      return NextResponse.json({ success: false, error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded' } }, { status: 429 })
    }

    // Read as text first so an oversized body is refused before JSON.parse allocates it.
    let raw: string
    try { raw = await req.text() } catch {
      return NextResponse.json({ success: false, error: { code: 'BAD_REQUEST', message: 'Invalid request' } }, { status: 400 })
    }
    if (raw.length > MAX_CONFIRM_BODY_BYTES) {
      return NextResponse.json({ success: false, error: { code: 'PAYLOAD_TOO_LARGE', message: `Maximum ${MAX_IMPORT_ROWS} rows per import` } }, { status: 413 })
    }
    let json: unknown
    try { json = JSON.parse(raw) } catch {
      return NextResponse.json({ success: false, error: { code: 'BAD_REQUEST', message: 'Invalid JSON' } }, { status: 400 })
    }

    // Unknown keys, including any `gym_id`, are dropped by the schema; the gym below
    // always comes from the session.
    const parsedBody = importConfirmSchema.safeParse(json)
    if (!parsedBody.success) {
      const issue = parsedBody.error.issues[0]
      const where = issue?.path.length ? ` (${issue.path.join('.')})` : ''
      return NextResponse.json(
        { success: false, error: { code: 'BAD_REQUEST', message: `${issue?.message ?? 'Invalid import data'}${where}` } },
        { status: 400 },
      )
    }
    let allRows = parsedBody.data.rows
    const today = todayIST()
    // The schema checks the date is real; "not absurdly far ahead" depends on today, so it is checked here.
    const badStart = allRows.findIndex(r => !parseStartDate(r.start_date, today).ok)
    if (badStart >= 0) {
      return NextResponse.json(
        { success: false, error: { code: 'BAD_REQUEST', message: `Start date looks wrong (rows.${badStart}.start_date)` } },
        { status: 400 },
      )
    }

    const gym = await getGymForUser(supabase, user.id)
    alertGymId = gym?.id
    if (!gym) {
      return NextResponse.json({ success: false, error: { code: 'NOT_FOUND', message: 'Gym not found' } }, { status: 404 })
    }
    const readOnly = assertGymWritable(gym)
    if (readOnly) return readOnly

    // A row that names a plan is checked against THIS gym's saved plans (server-resolved gym) and
    // takes label, category and exact length from them; what the browser sent for those is dropped.
    if (allRows.some(r => r.plan_name !== undefined)) {
      const { data: g, error: gErr } = await supabase.from('gyms').select('onboarding_data').eq('id', gym.id).single()
      if (gErr || !g) {
        log.error('import gym plans lookup failed', gErr)
        return NextResponse.json({ success: false, error: { code: 'DATABASE_ERROR', message: GENERIC_DB_MESSAGE } }, { status: 500 })
      }
      const applied = applyGymPlans(allRows, gymPlansFromOnboarding(g.onboarding_data))
      if (!applied.ok) {
        return NextResponse.json(
          { success: false, error: { code: 'BAD_REQUEST', message: `Plan is not one of your plans (rows.${applied.index}.plan_name)` } },
          { status: 400 },
        )
      }
      allRows = applied.rows
    }

    // A retry after a lost answer carries the same key, so the same list is not added twice. Asked
    // before the member check below, which would answer "all in your gym" about the first try's own rows.
    const duplicate = await claimIdempotencyKey(req, gym.id, 'import-confirm')
    if (duplicate) return duplicate

    // People the gym already has are left out unless the owner chose "Add anyway". The preview shows
    // the same, but an old tab may not know them yet, so this is what decides.
    const { keys: memberKeySet, error: existingErr } = await loadMemberKeys(supabase, gym.id)
    if (!memberKeySet) {
      log.error('import existing members lookup failed', existingErr)
      alertFailure('existing_lookup')
      return NextResponse.json({ success: false, error: { code: 'DATABASE_ERROR', message: GENERIC_DB_MESSAGE } }, { status: 500 })
    }
    const sent = allRows.length
    allRows = allRows.filter(r => r.add_anyway || !memberKeySet.has(personKey(r) ?? ''))
    const alreadyInGym = sent - allRows.length
    // The same for someone written twice in the file. Rows added on purpose are no reason to drop another.
    const repeated = repeatedRows(allRows, r => !r.add_anyway)
    allRows = allRows.filter((_, i) => !repeated.has(i))
    if (allRows.length === 0) {
      return NextResponse.json({
        success: true,
        data: { imported_count: 0, member_ids: [], memberships_created: 0, imported: 0, skipped: 0, already_in_gym: alreadyInGym, repeated_in_file: 0 },
      })
    }

    // Plan limits are decided here from the database, never from the request: a trial gym
    // imports only as many rows as fit under the plan member limit in total, same as a Free gym.
    const [planRes, countRes] = await Promise.all([
      supabase.from('gyms').select('plan_type').eq('id', gym.id).single(),
      supabase.from('members').select('id', { count: 'exact', head: true }).eq('gym_id', gym.id),
    ])
    if (planRes.error || countRes.error) {
      log.error('import plan lookup failed', planRes.error ?? countRes.error)
      alertFailure('plan_lookup')
      return NextResponse.json({ success: false, error: { code: 'DATABASE_ERROR', message: GENERIC_DB_MESSAGE } }, { status: 500 })
    }
    const take = importRowsToTake(planRes.data.plan_type, countRes.count ?? 0, allRows.length)
    // Nothing fits: answer with the upgrade message instead of inserting an empty batch.
    if (take === 0 && allRows.length > 0) return planLimitResponse()
    const skipped = allRows.length - take
    const rows = allRows.slice(0, take)

    // ── Step 1: current MAX member_number and which requested numbers are taken ──
    const requested = [...new Set(rows.map(r => r.member_number).filter((n): n is number => n !== undefined))]
    const [maxRes, takenRes] = await Promise.all([
      supabase.from('members').select('member_number').eq('gym_id', gym.id)
        .order('member_number', { ascending: false }).limit(1),
      requested.length > 0
        ? supabase.from('members').select('member_number').eq('gym_id', gym.id).in('member_number', requested)
        : Promise.resolve({ data: [] as { member_number: number }[], error: null }),
    ])
    if (maxRes.error || takenRes.error) {
      log.error('import number lookup failed', maxRes.error ?? takenRes.error)
      alertFailure('number_lookup')
      return NextResponse.json({ success: false, error: { code: 'DATABASE_ERROR', message: GENERIC_DB_MESSAGE } }, { status: 500 })
    }
    const maxExisting = parseInt(String(maxRes.data?.[0]?.member_number ?? '0')) || 0
    const takenInDb = new Set((takenRes.data ?? []).map(r => Number(r.member_number)))

    // ── Step 2: assign numbers. A number the file asks for is only a request: it is
    //    honoured when free in the DB and unused earlier in this batch, otherwise the
    //    row gets the next number above everything in use. Nothing the browser
    //    computed is trusted as final. ────────────────────────────────────────────
    const usedInBatch = new Set<number>()
    const assigned: (number | null)[] = rows.map(r => {
      const n = r.member_number
      if (n !== undefined && !takenInDb.has(n) && !usedInBatch.has(n)) { usedInBatch.add(n); return n }
      return null
    })
    let nextId = maxExisting + 1
    for (let i = 0; i < assigned.length; i++) {
      if (assigned[i] !== null) continue
      while (usedInBatch.has(nextId) || takenInDb.has(nextId)) nextId++
      assigned[i] = nextId
      usedInBatch.add(nextId++)
    }

    // ── Step 3: build insert payload (values already validated and capped) ───────
    const insertRows = rows.map((r, i) => ({
      gym_id:           gym.id,
      name:             r.name,
      phone:            normalizePhoneForImport(r.phone).phone,
      age:              r.age ?? null,
      gender:           r.gender ?? null,
      date_of_birth:    r.date_of_birth ?? null,
      area:             r.area || null,
      member_number:    assigned[i] as number,
      legacy_member_id: r.legacy_member_id || null,
      is_imported:      true,
    }))

    // ── Step 4: insert ────────────────────────────────────────────────────────
    const { data, error: insertErr } = await supabase
      .from('members')
      .insert(insertRows)
      .select('id')

    if (insertErr) {
      log.error('member insert failed', insertErr)
      // The DB trigger raised the cap (free_plan_member_limit / trial_member_limit):
      // a concurrent import got there first. Expected, so show the upgrade message, no alert.
      if (insertErr.code === '23514' && insertErr.message?.includes('member_limit')) {
        return planLimitResponse()
      }
      alertFailure('member_insert')
      const mapped = safeMapped(insertErr)
      return NextResponse.json(
        { success: false, error: { code: mapped.code, message: mapped.message } },
        { status: mapped.status },
      )
    }

    const memberIds = (data ?? []).map(d => d.id)

    // ── Step 5: insert the matching memberships ───────────────────────────────
    // Previously the browser did this with `supabase.from('memberships').insert()`
    // and supplied gym_id itself. Doing it here keeps gym_id server-derived and
    // removes the last direct database write from the import UI. Rows and
    // memberIds are index-aligned because the insert above preserves input order.
    const membershipRows = memberIds.map((memberId, i) => {
      const r = rows[i]
      const plan = r.plan
      // Counted from the sheet's start date over the plan's real length, never from today:
      // an existing member keeps the days they have left, and an ended plan stays ended.
      const { startDate: start, endDate } = resolveImportedMembership({
        startDate: r.start_date,
        durationMonths: monthsForPlan(plan, r.duration_months),
        today,
      })

      return {
        member_id: memberId,
        gym_id: gym.id,
        plan,
        category: r.category,
        start_date: start,
        end_date: endDate,
        // The import brings in member and plan details only. A payment taken before joining
        // GymFlow is not a collection, so no amount is recorded (it would feed Payments, the
        // dashboard and reports). The file's amount/payment mode are intentionally not stored.
        amount: 0,
        payment_mode: 'cash',
        created_at: `${start}T00:00:00Z`,
      }
    })

    if (membershipRows.length > 0) {
      const { error: membershipErr } = await supabase.from('memberships').insert(membershipRows)
      if (membershipErr) {
        // The members are already committed. Report the partial state clearly
        // rather than implying the whole import failed.
        log.error('membership insert failed', membershipErr)
        alertFailure('membership_insert')
        const mapped = safeMapped(membershipErr)
        return NextResponse.json(
          {
            success: false,
            error: {
              code: 'MEMBERSHIPS_FAILED',
              message: `Imported ${memberIds.length} members, but their memberships could not be created (${mapped.message}).`,
            },
            data: { imported_count: memberIds.length, member_ids: memberIds, memberships_created: false },
          },
          { status: mapped.status },
        )
      }
    }

    await Promise.all([
      deleteCache(cacheKeys.paymentsAll(gym.id)),
      deleteCache(cacheKeys.dashboard(gym.id, today)),
    ])

    // Queue the new members onto the gym's devices. Each device holds at most 100 pending commands, so more is pointless.
    await syncMembersToDevices(gym.id, memberIds.slice(0, 100), 'add')

    recordOwnerAction(supabase, req, 'IMPORT_CONFIRM')
    return NextResponse.json({
      success: true,
      data: {
        imported_count: memberIds.length,
        member_ids: memberIds,
        memberships_created: membershipRows.length,
        imported: memberIds.length,
        skipped,
        already_in_gym: alreadyInGym,
        repeated_in_file: repeated.size,
      },
      meta: { duration_ms: Date.now() - startTime },
    })
  } catch (err: unknown) {
    log.error('import confirm failed', err)
    alertFailure('unknown')
    return NextResponse.json(
      { success: false, error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } },
      { status: 500 },
    )
  }
}
