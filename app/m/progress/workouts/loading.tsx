import { MemberBody, MemberHero, heroTabs } from '@/components/member/MemberHero'
import { Bone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'
import { cn } from '@/lib/utils'

export default function WorkoutHistoryLoading() {
  return (
    <SkeletonScreen label="Loading workout history…" bar={{ title: 'Workout history', backHref: '/m/progress', backLabel: 'Back to progress' }}>
      <MemberHero>
        <div className="mt-0.5"><TextBone dark line={36} className="w-64" /></div>
        <div className={cn(heroTabs, 'mt-3.5')}>
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex h-11 flex-1 items-center justify-center"><TextBone dark line={22} className="w-14" /></div>
          ))}
        </div>
      </MemberHero>
      <MemberBody>
        <div className="flex gap-2">
          {['w-14', 'w-24', 'w-24'].map((w, i) => <Bone key={i} className={cn('h-11 !rounded-xl', w)} />)}
        </div>
        <TextBone line={26} className="w-28" />
        <div className="-mt-2 divide-y divide-surface-border border-b border-surface-border">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex min-h-[85px] items-center justify-between gap-3 py-2">
              <div className="min-w-0 flex-1">
                <TextBone line={20} className="w-40" />
                <TextBone line={25} className={i % 2 ? 'w-32' : 'w-44'} />
                <TextBone line={20} className="w-44" />
              </div>
              <Bone className="h-5 w-5" />
            </div>
          ))}
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
