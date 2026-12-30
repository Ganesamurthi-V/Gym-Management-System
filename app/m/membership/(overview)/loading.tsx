import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, DetailRowsBone, RingBone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

/** In its own route group, so it is not shown on the way to Renew or Pay dues. */
export default function MembershipLoading() {
  return (
    <SkeletonScreen label="Loading membership…" bar={{ title: 'Membership', backHref: '/m/profile' }}>
      <MemberHero>
        <div className="flex items-center gap-5">
          <RingBone size={148} className="[@media(max-height:500px)]:!w-[112px]" />
          <div className="min-w-0 flex-1">
            <TextBone dark line={36} className="w-32" />
            <div className="mt-0.5"><TextBone dark line={22} className="w-24" /></div>
            <TextBone dark line={22} className="w-28" />
          </div>
        </div>
      </MemberHero>
      <MemberBody>
        <Bone className="h-[54px] w-full rounded-[14px]" />
        <div className="border-t border-surface-border">
          <DetailRowsBone rows={5} />
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
