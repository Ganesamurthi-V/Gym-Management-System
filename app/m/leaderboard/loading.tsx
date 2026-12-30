import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

/** Second, first and third place, as they stand on the page. */
const STEPS = [
  'h-[78px] [@media(max-height:500px)]:h-[52px]',
  'h-[102px] [@media(max-height:500px)]:h-[60px]',
  'h-16 [@media(max-height:500px)]:h-11',
]

/** Shown only on a first load; repeat visits come from the client Router Cache. */
export default function LeaderboardLoading() {
  return (
    <SkeletonScreen label="Loading leaderboard…" bar={{ title: 'Leaderboard', circles: 1 }}>
      <MemberHero className="pb-0">
        {/* Rewards / Leaderboard switch, then the four boards */}
        <Bone dark className="mb-2.5 h-11 w-full !rounded-none bg-hero-raised" />
        <div className="flex gap-1.5">
          {[0, 1, 2, 3].map((i) => <Bone key={i} dark className="h-11 flex-1 !rounded-xl" />)}
        </div>
        <div className="mt-3.5 grid grid-cols-3 items-end gap-2 [@media(max-height:500px)]:mt-3">
          {STEPS.map((step) => (
            <div key={step} className="flex min-w-0 flex-col items-center">
              <Bone dark className="h-12 w-12 [@media(max-height:500px)]:h-9 [@media(max-height:500px)]:w-9" />
              <div className="mt-[5px]"><TextBone dark line={19} className="w-16" /></div>
              <TextBone dark line={19} className="w-12" />
              <Bone dark className={`mt-1.5 w-full !rounded-b-none !rounded-t-[14px] ${step}`} />
            </div>
          ))}
        </div>
      </MemberHero>
      <MemberBody>
        <TextBone line={24} className="w-60" />
        <div className="border-t border-surface-border pt-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex min-h-[54px] items-center gap-3.5 py-1.5">
              <Bone className="h-[18px] w-[14px]" />
              <Bone className="h-[34px] w-[34px]" />
              <div className="flex-1"><TextBone line={24} className={i % 2 ? 'w-24' : 'w-32'} /></div>
              <TextBone line={24} className="w-14" />
            </div>
          ))}
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
