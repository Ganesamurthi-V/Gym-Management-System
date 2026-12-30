import { getMembershipPageData } from '@/lib/member/member-data'
import { getRenewalPageData } from '@/lib/member/renewal-data'
import RenewClient from './RenewClient'

export default async function RenewPage() {
  const [data, membership] = await Promise.all([getRenewalPageData(), getMembershipPageData()])
  // Null also means a plan-blocked member: render nothing; the layout shows the notice.
  if (!data) return null

  const latest = membership?.state.latest
  const running = latest && (membership.state.status === 'active' || membership.state.status === 'expiring')

  return (
    <RenewClient
      data={data}
      currentPlan={running ? { duration: latest.plan, category: latest.category, amount: latest.amount } : null}
      // The newest end date of any plan, which is where the server starts a renewal from. Undefined when
      // there is nothing to go on (also a failed read), so no new end date is promised.
      paidUntil={membership?.memberships.map((m) => m.end_date).sort().at(-1)}
    />
  )
}
