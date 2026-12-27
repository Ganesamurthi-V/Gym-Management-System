import { HeroSkeleton } from '@/components/member/HeroSkeleton'

export default function PayDueLoading() {
  return <HeroSkeleton label="Loading dues…" cards={['h-36', 'h-28']} />
}
