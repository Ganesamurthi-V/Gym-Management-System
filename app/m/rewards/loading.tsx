import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, RingBone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

export default function RewardsLoading() {
  return (
    <SkeletonScreen label="Loading rewards…" bar={{ title: 'Rewards', circles: 1 }} wide>
      <MemberHero>
        {/* Rewards / Leaderboard switch */}
        <Bone dark className="mb-4 h-[52px] w-full bg-hero-raised [@media(max-height:500px)]:mb-2" />
        <div className="mt-1 flex items-center gap-4 xs:gap-5">
          <RingBone size={148} className="!w-[116px] xs:!w-[148px] [@media(max-height:500px)]:!w-[100px]" />
          <div className="min-w-0 flex-1">
            <TextBone dark line={42} className="w-28" />
            <TextBone dark line={22} className="w-20" />
            <div className="mt-1.5"><TextBone dark line={24} className="w-36" /></div>
            <TextBone dark line={22} className="w-28" />
          </div>
        </div>
      </MemberHero>
      <MemberBody>
        {/* Own rank */}
        <div className="flex min-h-[44px] items-center gap-3.5">
          <TextBone line={40} className="w-12" />
          <div className="flex-1">
            <TextBone line={22} className="w-32" />
            <TextBone line={20} className="w-48" />
          </div>
        </div>
        {/* Badges */}
        <div className="mt-1 flex items-center justify-between gap-3">
          <TextBone line={26} className="w-20" />
          <TextBone line={22} className="w-28" />
        </div>
        <div className="flex gap-2">
          {['w-[50px]', 'w-[80px]', 'w-[84px]'].map((w) => <Bone key={w} className={`h-11 !rounded-xl ${w}`} />)}
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3 lg:grid-cols-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex flex-col items-center">
              <Bone className="h-[76px] w-[76px]" />
              <div className="mt-2"><TextBone line={21} className="w-24" /></div>
              <TextBone line={19} className="w-28" />
              <TextBone line={19} className="w-20" />
            </div>
          ))}
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
