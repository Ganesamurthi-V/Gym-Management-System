import { HeroSkeleton } from '@/components/member/HeroSkeleton'

/**
 * Instant loading shell for every member route.
 *
 * Because this sits inside the `(member)` group, the layout (and therefore the
 * BottomNav) renders immediately and stays interactive while the page's data
 * streams in. Without this file the browser sat on the previous page for the
 * full server render, which is what made navigation feel like a 2-4s freeze.
 *
 * Repeat visits to an already-seen tab are served from the client Router Cache
 * (see `experimental.staleTimes` in next.config.mjs), so this skeleton is only
 * shown on a genuine first load — never on a cached tab switch.
 */
export default function MemberLoading() {
  return (
    <div className="page-wide">
      <HeroSkeleton label="Loading…" dial cards={['h-[89px]', 'h-[168px]']} />
    </div>
  )
}
