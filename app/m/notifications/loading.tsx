import { HeroSkeleton } from '@/components/member/HeroSkeleton'

export default function Loading() {
  return <HeroSkeleton label="Loading notifications…" cards={['h-28', 'h-28', 'h-28']} />
}
