import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, RingBone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

export default function HomeLoading() {
  return (
    <SkeletonScreen label="Loading home…" bar={{ circles: 1 }}>
      <MemberHero>
        <div className="flex flex-col items-center">
          <TextBone dark line={36} className="w-64" />
          <div className="mt-0.5"><TextBone dark line={20} className="w-56" /></div>
        </div>
        <RingBone size={196} className="mx-auto mt-3.5 [@media(max-height:600px)]:mt-2" />
        <div className="mx-auto mt-3.5 flex max-w-sm justify-between [@media(max-height:600px)]:mt-2">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="flex w-[42px] min-w-0 flex-col items-center gap-[7px]">
              <TextBone dark line={18} className="w-6" />
              <Bone dark className="h-8 w-8" />
            </div>
          ))}
        </div>
      </MemberHero>
      <MemberBody>
        {/* Next workout */}
        <div className="tint flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <TextBone line={30} className="w-40" />
            <TextBone line={22} className="w-28" />
          </div>
          <Bone className="h-[52px] w-[88px] !rounded-[14px]" />
        </div>
        {/* Streak, level, membership */}
        <div>
          <div className="flex divide-x divide-surface-border pb-[18px]">
            {['pr-[18px]', 'pl-[18px]'].map((side) => (
              <div key={side} className={`min-w-0 flex-1 ${side}`}>
                <TextBone line={22} className="w-14" />
                <div className="mt-0.5"><TextBone line={40} className="w-16" /></div>
                <TextBone line={20} className="w-28" />
              </div>
            ))}
          </div>
          <div className="flex min-h-[60px] items-center gap-3 border-y border-surface-border">
            <Bone className="h-[22px] w-[22px]" />
            <div className="flex-1"><TextBone line={22} className="w-24" /></div>
            <TextBone line={22} className="w-20" />
          </div>
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
