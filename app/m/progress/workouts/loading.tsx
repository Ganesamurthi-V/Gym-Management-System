import { HeroSkeleton } from '@/components/member/HeroSkeleton'

export default function WorkoutHistoryLoading() {
  return <HeroSkeleton label="Loading workout history…" cards={['h-28', 'h-28', 'h-28']} />
}
