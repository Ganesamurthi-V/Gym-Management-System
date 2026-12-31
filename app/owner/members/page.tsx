import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import { requireOwnerAccess } from '@/lib/owner/access'
import PlanNotice from '@/components/subscription/PlanNotice'
import { PLAN_MEMBER_LIMIT, isFreePlan, planAllowsWhatsApp } from '@/lib/subscription-utils'
import { getPlatformPrices } from '@/lib/platformPrices'
import { MembersClient } from './MembersClient'
import { readAllMembers, toMemberRows, type MemberQueryRow } from './memberList'
import { RequestLogger, apiLogger } from '@/lib/logger'
import { timed } from '@/lib/perf'

// No `revalidate` export: this page reads the auth cookie, which already makes
// it dynamic, so the export was redundant. Repeat visits are served from the
// client Router Cache (see experimental.staleTimes in next.config.js).

/**
 * REMOVED: the 300s Upstash `members_list` cache.
 *
 * The cached payload was ~55KB, and this project's Upstash instance takes
 * ~2563ms (median) to GET 55KB over its REST API — versus ~409-613ms to just
 * re-run the queries against Postgres. The cache was costing about 2 extra
 * seconds per page load to avoid half a second of database work, and it was the
 * single largest source of latency on this route.
 *
 * `lib/cache.ts` now refuses to store payloads above MAX_CACHEABLE_BYTES so this
 * cannot be reintroduced by accident.
 *
 * The three queries are also collapsed into ONE PostgREST embedded join.
 * Previously the members query had to resolve first to supply member IDs for the
 * two `.in(...)` membership queries — two serial stages. Fetching memberships
 * nested under members removes that dependency entirely
 * (measured: 407ms median / 205ms min, vs 519ms / 409ms).
 */
async function getMembersData(gymId: string, logger: RequestLogger) {
  logger.info('ENTER getMembersData')
  const supabase = await createClient()

  logger.start('FETCH_MEMBERS')
  // Every member, not only the newest: search, filters, counts and the duplicate ID check run in the
  // browser and have to see everybody.
  const { rows: members, count } = await timed('members + memberships (joined)', () =>
    readAllMembers<MemberQueryRow>((from, to, withCount) =>
      supabase
        .from('members')
        .select(
          'id, member_number, name, phone, gender, age, pending_amount, created_at,' +
          ' memberships!fk_memberships_member_same_gym(plan, start_date, end_date, amount, category, created_at)',
          withCount ? { count: 'exact' } : undefined
        )
        .eq('gym_id', gymId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to)
    )
  ).catch((error) => {
    // A failed query used to fall through to `data ?? []`, which rendered an empty
    // Members page (0 members) while the dashboard, on a different query, still
    // showed the real numbers. Fail loudly so the error boundary reports it.
    logger.error('FETCH_MEMBERS_FAILED', error)
    throw new Error(`Could not load members: ${error.message}`)
  })
  logger.end('FETCH_MEMBERS')

  logger.start('AGGREGATION')
  const result = toMemberRows(members)
  logger.end('AGGREGATION')

  return { result, count }
}

export default async function MembersPage() {
  const logger = apiLogger('MEMBERS')
  
  try {
    logger.start('AUTH')
    const { gym } = await requireOwnerAccess()
    logger.end('AUTH')

    logger.start('FETCH')
    const { result, count } = await getMembersData(gym.id, logger)
    logger.end('FETCH')
    
    // Security/perf: do NOT log the full member payload — it contains PII
    // (names, phone numbers) and serializing hundreds of records on every
    // request is pure overhead. Log only non-sensitive counts.
    logger.info('Payload ready', { returned: result.length, count })
    logger.summary(200)

    // Plan notices come from the server-resolved plan, never from the client. `count` is
    // the gym's real member total (exact count).
    const free = isFreePlan(gym.plan_type)
    // The add-on banner quotes a price, so it is shown only when the price could be read.
    const addonPrices = free && !planAllowsWhatsApp(gym.plan_type, gym.whatsapp_addon_until, new Date())
      ? await getPlatformPrices()
      : null
    const showAddonPromo = addonPrices !== null
    const freeLimitReached = free && count >= PLAN_MEMBER_LIMIT
    const trialOverLimit = gym.plan_type === 'trial' && count >= PLAN_MEMBER_LIMIT

    return (
      <div className="space-y-4 md:space-y-5">
        {(showAddonPromo || freeLimitReached || trialOverLimit) && (
          <div className="space-y-2">
            {showAddonPromo && (
              <PlanNotice
                tone="info"
                message={`WhatsApp automation: just ₹${addonPrices?.whatsappAddonPriceInr} per month`}
                action={{ href: '/owner/subscription#whatsapp-addon', label: 'Buy add-on' }}
              />
            )}
            {freeLimitReached && (
              <PlanNotice
                tone="warning"
                message={`You have reached the ${PLAN_MEMBER_LIMIT}-member free forever plan limit. Upgrade to a paid plan to add more.`}
                action={{ href: '/owner/subscription', label: 'Upgrade' }}
              />
            )}
            {trialOverLimit && (
              <PlanNotice
                tone="warning"
                message={`Member App and WhatsApp work for the first ${PLAN_MEMBER_LIMIT} members on the trial. Upgrade to a paid plan to include everyone.`}
                action={{ href: '/owner/subscription', label: 'Upgrade' }}
              />
            )}
          </div>
        )}
        <Suspense fallback={<div className="p-8 text-center text-slate-500">Loading members...</div>}>
          <MembersClient members={result} gymId={gym.id} totalCount={count} importBlocked={(free || gym.plan_type === 'trial') && count >= PLAN_MEMBER_LIMIT} />
        </Suspense>
      </div>
    )
  } catch (error: any) {
    logger.error('ERROR', error)
    throw error
  }
}
