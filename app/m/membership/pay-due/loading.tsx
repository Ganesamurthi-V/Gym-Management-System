import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

export default function PayDueLoading() {
  return (
    <SkeletonScreen label="Loading dues…" bar={{ title: 'Pay dues', backHref: '/m/membership' }}>
      <MemberHero>
        <TextBone dark line={22} className="w-28" />
        <TextBone dark line={54} className="w-32" />
      </MemberHero>
      <MemberBody>
        {/* Amount to pay */}
        <div>
          <div className="mb-2"><TextBone line={22} className="w-28" /></div>
          <Bone className="h-[64px] w-full rounded-[14px]" />
          <div className="mt-2.5 flex gap-2">
            <Bone className="h-11 w-28 rounded-xl" />
            <Bone className="h-11 w-24 rounded-xl" />
          </div>
          <div className="mt-2.5"><TextBone line={22} className="w-64" /></div>
        </div>
        <div className="divide-y divide-surface-border border-t border-surface-border">
          {[0, 1].map((i) => (
            <div key={i} className="flex min-h-[50px] items-center justify-between py-2">
              <TextBone line={24} className="w-28" />
              <TextBone line={24} className="w-16" />
            </div>
          ))}
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
