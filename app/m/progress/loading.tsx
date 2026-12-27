import { HeroSkeleton } from '@/components/member/HeroSkeleton'

export default function ProgressLoading() {
  return (
    <div className="page-wide">
      <HeroSkeleton label="Loading progress…" cards={['h-56', 'h-44', 'h-32']} />
    </div>
  )
}
