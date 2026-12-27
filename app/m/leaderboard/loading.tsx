import { HeroSkeleton } from '@/components/member/HeroSkeleton'

/** Shown only on a first load; repeat visits come from the client Router Cache. */
export default function LeaderboardLoading() {
  return <HeroSkeleton label="Loading leaderboard…" dial cards={['h-20', 'h-64']} />
}
