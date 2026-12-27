import { HeroSkeleton } from '@/components/member/HeroSkeleton'

export default function EntriesLoading() {
  return <HeroSkeleton label="Loading entries…" cards={['h-96']} />
}
