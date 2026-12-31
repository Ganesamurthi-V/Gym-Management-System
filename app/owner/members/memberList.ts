import { getDaysRemaining, getMemberStatus } from '@/lib/utils'
import { PAGE_SIZE } from '@/lib/supabase/fetch-all'
import type { MemberListRow } from '@/lib/optimistic/members'
import type { Member, Membership } from '@/types'

/** What the Members page reads for each member. A membership's `created_at` only picks the latest. */
export type MemberQueryRow = Pick<
  Member, 'id' | 'member_number' | 'name' | 'phone' | 'gender' | 'age' | 'pending_amount' | 'created_at'
> & {
  memberships: Pick<Membership, 'plan' | 'category' | 'start_date' | 'end_date' | 'amount' | 'created_at'>[] | null
}

type QueryMembership = NonNullable<MemberQueryRow['memberships']>[number]

/** The row sent to the browser: every member of the gym goes, so only the fields the list reads. */
export function toMemberRow({ memberships, ...member }: MemberQueryRow): MemberListRow {
  let latest = null as QueryMembership | null
  let oldest = null as QueryMembership | null
  for (const ms of memberships ?? []) {
    if (!latest || (ms.created_at ?? '') > (latest.created_at ?? '')) latest = ms
    if (!oldest || (ms.start_date ?? '') < (oldest.start_date ?? '')) oldest = ms
  }

  return {
    ...member,
    latest_membership: latest && {
      plan: latest.plan,
      category: latest.category,
      start_date: latest.start_date,
      end_date: latest.end_date,
      amount: latest.amount,
    },
    status: latest ? getMemberStatus(latest.end_date) : 'expired',
    days_remaining: latest ? getDaysRemaining(latest.end_date) : -999,
    join_date: oldest?.start_date?.substring(0, 10) || member.created_at?.substring(0, 10) || '',
  }
}

const STATUS_ORDER = { expiring: 0, active: 1, expired: 2 }

/** Expiring first, then active, then expired; alphabetical within each. */
export function toMemberRows(members: MemberQueryRow[]): MemberListRow[] {
  return members.map(toMemberRow)
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name))
}

/** Pages after the first that are requested at the same time. */
const PARALLEL_PAGES = 5

type PageResult = { data: unknown; count?: number | null; error: { message: string } | null }

/**
 * Read every member. The first page brings the exact count, so the rest can be requested together
 * instead of one round trip after another. Throws the error of any failed page.
 */
export async function readAllMembers<T extends { id: string }>(
  page: (from: number, to: number, withCount: boolean) => PromiseLike<PageResult>,
): Promise<{ rows: T[]; count: number }> {
  const read = async (index: number) => {
    const from = index * PAGE_SIZE
    const res = await page(from, from + PAGE_SIZE - 1, index === 0)
    if (res.error) throw res.error
    return res
  }

  const first = await read(0)
  const count = first.count ?? 0
  const batches = [(first.data ?? []) as T[]]
  const pages = Math.ceil(count / PAGE_SIZE)
  for (let next = 1; next < pages; next += PARALLEL_PAGES) {
    const group = Array.from({ length: Math.min(PARALLEL_PAGES, pages - next) }, (_, i) => read(next + i))
    for (const res of await Promise.all(group)) batches.push((res.data ?? []) as T[])
  }

  // A member added while the pages were being read pushes a row onto the next page as well.
  const byId = new Map(batches.flat().map((row) => [row.id, row]))
  return { rows: Array.from(byId.values()), count }
}
