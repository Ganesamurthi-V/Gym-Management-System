import { getMembershipPageData } from '@/lib/member/member-data'
import { formatDate } from '@/lib/member/member-utils'
import { startPageTimer } from '@/lib/perf'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { FadeIn } from '@/components/ui/motion'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import MembershipCardClient from './MembershipCardClient'

// Dynamic via the auth cookie; see the note in home/page.tsx on why a
// route-level `revalidate` cannot be used for per-user pages.

export default async function MembershipCardPage() {
  const done = startPageTimer('membership/card')

  // member + gym + memberships fetched in parallel (one round trip, not three)
  const data = await getMembershipPageData()
  if (!data) {
    done()
    // Null also means a plan-blocked member: render nothing; the layout shows the notice.
    return null
  }
  const { member, gym, state } = data
  const { status, daysLeft, latest } = state

  done()

  const memberCode = member.member_code ?? `GF${String(member.member_number).padStart(5, '0')}`

  return (
    <div className="page-wide">
      <MemberTopBar variant="sub" title="My QR" backHref="/m/membership" />
      {/* Deeper overlap than usual: the QR card sits well into the header panel. */}
      {/* A phone held sideways has little height: one thin header line leaves the room to the QR code. */}
      <MemberHero overlap className="pb-[150px] [@media(max-height:500px)]:pb-3">
        <div className="pb-1 text-center [@media(max-height:500px)]:flex [@media(max-height:500px)]:items-baseline [@media(max-height:500px)]:justify-center [@media(max-height:500px)]:gap-3">
          <HeroTitle className="text-balance text-2xl leading-[30px] xs:text-[28px] xs:leading-[34px] [@media(max-height:500px)]:text-xl">Show this at the entrance</HeroTitle>
          <HeroText className="mt-0.5 break-words [@media(max-height:500px)]:min-w-0 [@media(max-height:500px)]:truncate">{gym.name}</HeroText>
        </div>
      </MemberHero>
      <MemberBody overlap className="-mt-[120px] [@media(max-height:500px)]:mt-0 [@media(max-height:500px)]:pt-1">
        {/* One centred column when upright, two beside each other when wide and sideways. */}
        <FadeIn className="mx-auto flex w-full max-w-md flex-col gap-3.5 md:landscape:max-w-none md:landscape:grid md:landscape:grid-cols-2 md:landscape:items-start md:[@media(max-height:500px)]:grid-cols-[auto_minmax(0,1fr)]">
          <MembershipCardClient
            memberName={member.name}
            memberCode={memberCode}
            plan={latest?.plan ?? null}
            endDate={latest?.end_date ? formatDate(latest.end_date) : null}
            status={status}
            daysLeft={daysLeft}
          />
        </FadeIn>
      </MemberBody>
    </div>
  )
}
