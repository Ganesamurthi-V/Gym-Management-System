import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, DetailRowsBone, RowBone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

export default function ProfileLoading() {
  return (
    <SkeletonScreen label="Loading your profile…" bar={{ title: 'Account', circles: 1 }}>
      <MemberHero>
        <div className="flex items-center gap-4 pb-1 max-[359px]:gap-3">
          <Bone dark className="h-[84px] w-[84px] max-[359px]:h-[64px] max-[359px]:w-[64px]" />
          <div className="min-w-0 flex-1">
            <TextBone dark line={34} className="w-44" />
            <TextBone dark line={22} className="w-24" />
            <TextBone dark line={22} className="w-40" />
          </div>
        </div>
      </MemberHero>
      <MemberBody>
        {/* Membership, with its two buttons */}
        <div className="tint">
          <TextBone line={28} className="w-32" />
          <TextBone line={22} className="w-44" />
          <div className="mt-3.5 grid grid-cols-2 gap-2.5">
            <Bone className="h-[50px] w-full rounded-[14px]" />
            <Bone className="h-[50px] w-full rounded-[14px]" />
          </div>
        </div>
        <div className="border-t border-surface-border pt-1.5"><RowBone /></div>
        {/* Switches */}
        <div className="-mt-3 divide-y divide-surface-border border-t border-surface-border">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex min-h-[58px] items-center justify-between gap-3">
              <TextBone line={22} className="w-44" />
              <Bone className="h-8 w-14" />
            </div>
          ))}
        </div>
        <div className="-mt-[18px] border-t border-surface-border pt-4">
          <TextBone line={26} className="w-36" />
          <DetailRowsBone rows={6} />
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
