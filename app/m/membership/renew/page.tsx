import { MemberTopBar } from '@/components/member/MemberTopBar'
import { getRenewalPageData } from '@/lib/member/renewal-data'
import RenewClient from './RenewClient'

export default async function RenewPage() {
  const data = await getRenewalPageData()
  // Null also means a plan-blocked member: render nothing; the layout shows the notice.
  if (!data) return null

  return (
    <>
      <MemberTopBar variant="sub" title="Renew membership" backHref="/m/membership" />
      <RenewClient data={data} />
    </>
  )
}
