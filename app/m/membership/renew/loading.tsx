import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

export default function RenewLoading() {
  return (
    <SkeletonScreen label="Loading renewal…" bar={{ title: 'Renew membership', backHref: '/m/membership' }}>
      <MemberHero>
        {/* Checkout steps */}
        <div className="flex gap-2">
          {[0, 1].map((i) => (
            <div key={i} className="min-h-[44px] min-w-0 flex-1">
              <Bone dark className="mb-[9px] h-[5px] w-full rounded-none" />
              <TextBone dark line={20} className="w-14" />
            </div>
          ))}
        </div>
        <div className="mt-2 [@media(max-height:500px)]:mt-0"><TextBone dark line={36} className="w-52" /></div>
      </MemberHero>
      <MemberBody>
        <TextBone line={22} className="w-44" />
        <div className="grid gap-[18px] md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex min-h-[76px] items-center gap-3 rounded-2xl border border-surface-border px-4 py-3">
              <div className="min-w-0 flex-1">
                <TextBone line={25} className={i % 2 ? 'w-24' : 'w-32'} />
                <TextBone line={20} className="w-20" />
              </div>
              <TextBone line={28} className="w-16" />
            </div>
          ))}
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
