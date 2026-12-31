import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

export default function WorkoutLoading() {
  return (
    <SkeletonScreen label="Loading workout…" bar={{ title: 'Workout', circles: 1 }}>
      <MemberHero>
        {/* Day tabs */}
        <div className="flex h-11 items-center justify-around border-b border-[#3A3D42]">
          {Array.from({ length: 6 }, (_, i) => <TextBone key={i} dark line={22} className="w-8" />)}
        </div>
        <div className="mt-4 [@media(max-height:500px)]:mt-2"><TextBone dark line={44} className="w-56" /></div>
        <TextBone dark line={22} className="w-48" />
      </MemberHero>
      <MemberBody>
        <div className="divide-y divide-surface-border">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex min-h-[63px] items-center gap-3 py-2">
              <TextBone line={23} className="w-[18px]" />
              <div className="min-w-0 flex-1">
                <TextBone line={23} className={i % 2 ? 'w-32' : 'w-44'} />
                <TextBone line={20} className="w-24" />
              </div>
              <div className="flex flex-col items-end">
                <TextBone line={23} className="w-14" />
                <TextBone line={20} className="w-16" />
              </div>
            </div>
          ))}
        </div>
        <Bone className="h-[54px] w-full !rounded-[14px]" />
      </MemberBody>
    </SkeletonScreen>
  )
}
