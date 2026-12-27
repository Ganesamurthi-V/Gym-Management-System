import { HeroSkeleton } from '@/components/member/HeroSkeleton'

export default function ProgressLoading() {
  return (
    <div className="page-wide">
      <HeroSkeleton label="Loading progress…" cards={['h-[84px]', 'h-40', 'h-16']} />
    </div>
  )
}
