import { HeroSkeleton } from '@/components/member/HeroSkeleton'

export default function RenewLoading() {
  return <HeroSkeleton label="Loading renewal…" cards={['h-20', 'h-20', 'h-20']} />
}
