import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

export default function EntriesLoading() {
  return (
    <SkeletonScreen label="Loading entries…" bar={{ title: 'Entries', backHref: '/m/progress?tab=body', backLabel: 'Back to Body' }}>
      <MemberHero>
        <div className="mt-0.5"><TextBone dark line={36} className="w-32" /></div>
        <div className="mt-0.5"><TextBone dark line={22} className="w-44" /></div>
      </MemberHero>
      <MemberBody className="pt-2">
        <div className="divide-y divide-surface-border border-b border-surface-border">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex min-h-[72px] items-center gap-2.5 py-2.5">
              <div className="min-w-0 flex-1">
                <TextBone line={24} className="w-36" />
                {i % 2 === 0 && <TextBone line={20} className="w-48" />}
              </div>
              <TextBone line={22} className="w-10" />
              <Bone className="h-5 w-5" />
            </div>
          ))}
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
