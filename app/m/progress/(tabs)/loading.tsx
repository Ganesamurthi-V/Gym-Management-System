import { MemberBody, MemberHero, heroTabs } from '@/components/member/MemberHero'
import { Bone, RowBone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'
import { cn } from '@/lib/utils'

/** The Overview tab, which Progress opens on. In its own route group, so it is not shown on the way to Entries or Workout history. */
export default function ProgressLoading() {
  return (
    <SkeletonScreen label="Loading progress…" bar={{ title: 'Progress', circles: 1 }} wide>
      {/* Overview / Body / Plan */}
      <div className="bg-hero">
        <div className="page-container">
          <div className={cn(heroTabs, 'h-[45px] items-center justify-around')}>
            {[0, 1, 2].map((i) => <Bone key={i} dark className="h-3 w-16" />)}
          </div>
        </div>
      </div>
      <MemberHero>
        <div className="pt-4 md:grid md:grid-cols-2 md:items-center md:gap-x-7">
          <div className="min-w-0">
            <TextBone dark line={22} className="w-40" />
            <TextBone dark line={50} className="w-36" />
          </div>
          {/* The weight line: as tall as the chart in `HeroLine` */}
          <div className="mt-2 flex h-32 items-center md:mt-0 [@media(max-height:700px)]:h-[104px] [@media(min-width:768px)_and_(max-height:500px)]:h-[96px]">
            <Bone dark className="h-1.5 w-full" />
          </div>
        </div>
      </MemberHero>
      <MemberBody>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <TextBone line={26} className="w-36" />
            <TextBone line={20} className="w-32" />
          </div>
          <Bone className="h-[52px] w-[130px] rounded-[14px]" />
        </div>
        <div className="flex items-end gap-[18px] border-t border-surface-border pt-4">
          <div className="shrink-0">
            <TextBone line={40} className="w-12" />
            <TextBone line={22} className="w-28" />
          </div>
          <Bone className="h-[62px] min-w-0 flex-1 rounded-lg" />
        </div>
        <div className="divide-y divide-surface-border border-y border-surface-border">
          <RowBone className="min-h-[68px]" />
          <RowBone className="min-h-[68px]" />
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
