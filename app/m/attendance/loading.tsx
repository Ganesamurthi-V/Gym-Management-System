import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

export default function AttendanceLoading() {
  return (
    <SkeletonScreen label="Loading attendance…" bar={{ title: 'Attendance', backHref: '/m/home' }}>
      <MemberHero>
        {/* Month, with the arrows either side */}
        <div className="flex h-11 items-center justify-between">
          <Bone dark className="h-6 w-6" />
          <TextBone dark line={28} className="w-44" />
          <Bone dark className="h-6 w-6" />
        </div>
        <div className="-mx-2 mt-1 grid grid-cols-7 justify-items-center">
          {Array.from({ length: 7 }, (_, i) => <TextBone key={i} dark line={20} className="w-6" />)}
        </div>
        <div className="-mx-2 mt-1 grid grid-cols-7 justify-items-center gap-y-0.5">
          {Array.from({ length: 35 }, (_, i) => (
            <div key={i} className="flex h-[46px] w-full items-center justify-center">
              <Bone dark className="aspect-square w-full max-w-[38px]" />
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-center gap-5">
          <TextBone dark line={20} className="w-16" />
          <TextBone dark line={20} className="w-16" />
        </div>
      </MemberHero>
      <MemberBody>
        {/* This month, this week, last 6 months */}
        <div className="flex divide-x divide-surface-border">
          {[0, 1, 2].map((i) => (
            <div key={i} className="min-w-0 flex-1 pl-4 first:pl-0">
              <TextBone line={34} className="w-8" />
              <TextBone line={22} className="w-[72px]" />
            </div>
          ))}
        </div>
        <div className="border-t border-surface-border pt-4">
          <TextBone line={26} className="w-32" />
          <div className="divide-y divide-surface-border">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="py-2.5">
                <TextBone line={22} className="w-48" />
                <TextBone line={20} className="w-32" />
              </div>
            ))}
          </div>
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
