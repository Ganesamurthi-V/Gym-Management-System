import { requireOwnerAccess } from '@/lib/owner/access'
import { getOwnerOnlinePayments, getOwnerRenewalRequests } from '@/lib/owner/renewal-data'
import { RenewalsClient } from './RenewalsClient'

export default async function RenewalsPage() {
  const { gym } = await requireOwnerAccess()

  const [pending, reviewedAll, online] = await Promise.all([
    getOwnerRenewalRequests(gym.id, 'pending'),
    getOwnerRenewalRequests(gym.id),
    getOwnerOnlinePayments(gym.id),
  ])

  // Recently reviewed: approved/rejected in the last 30 days, capped at 50 (list is newest first).
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
  const reviewed = reviewedAll
    .filter(r => r.status !== 'pending' && new Date(r.reviewedAt ?? r.createdAt).getTime() >= cutoff)
    .slice(0, 50)

  return <RenewalsClient pending={pending} reviewed={reviewed} online={online} />
}
