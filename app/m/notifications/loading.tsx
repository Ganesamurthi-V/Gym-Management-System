import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { Bone, SkeletonScreen, TextBone } from '@/components/member/Skeleton'

export default function NotificationsLoading() {
  return (
    <SkeletonScreen label="Loading notifications…" bar={{ title: 'Notifications', backHref: '/m/home', backLabel: 'Back to home' }}>
      <MemberHero>
        <div className="mb-2"><TextBone dark line={36} className="w-52" /></div>
        {/* The push switch's line; `PushHeaderButton` holds the same height until it knows its state. */}
        <div className="min-h-[44px]" />
      </MemberHero>
      <MemberBody>
        <div className="divide-y divide-surface-border">
          {[2, 1, 2, 1].map((bodyLines, i) => (
            <div key={i} className="flex gap-3.5 py-4">
              <Bone className="h-11 w-11" />
              <div className="min-w-0 flex-1">
                <TextBone line={20} className="w-28" />
                <TextBone line={24} className="w-48" />
                <TextBone line={22} className="w-full" />
                {bodyLines > 1 && <TextBone line={22} className="w-2/3" />}
              </div>
            </div>
          ))}
        </div>
      </MemberBody>
    </SkeletonScreen>
  )
}
