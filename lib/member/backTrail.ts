/**
 * Where the member app's Back arrow goes: the screen this one was opened from, not a fixed parent.
 * Pure rules plus one small in-memory trail; a reload forgets it and Back uses the page's own `backHref`.
 */

/** Screens in the bottom menu. They have no Back arrow, so nothing is remembered for them. */
const TABS = ['/m/home', '/m/progress', '/m/workout', '/m/rewards', '/m/profile'] as const
/** Checkout screens. A screen opened from one goes back to where the checkout was opened, not into it. */
const CHECKOUT = ['/m/membership/renew', '/m/membership/pay-due']

export type Trail = Readonly<Record<string, string>>

/** The trail after moving from `prev` to `next`. Going back (next is where prev was opened from) records nothing. */
export function nextTrail(trail: Trail, prev: string | null, next: string): Trail {
  if (!prev || prev === next || (TABS as readonly string[]).includes(next) || trail[prev] === next) return trail
  const from = CHECKOUT.includes(prev) ? trail[prev] : prev
  if (!from || from === next) return trail
  return { ...trail, [next]: from }
}

/** The menu tab a screen was reached from, following the trail back; null when it is not known. */
export function rootTab(trail: Trail, path: string): string | null {
  let at: string | undefined = path
  for (let i = 0; at && i < 8; i++) {
    const here: string = at
    const tab = TABS.find((t) => t === here)
    if (tab) return tab
    at = trail[here]
  }
  return null
}

let trail: Trail = {}
let last: string | null = null

/** Called by the bottom menu on every path change. Returns the updated trail. */
export function recordPath(path: string): Trail {
  trail = nextTrail(trail, last, path)
  last = path
  return trail
}

/** The open tab of a screen that keeps it in its URL, so Back returns to that tab. */
const views: Record<string, string> = {}

export function rememberView(path: string, url: string): void {
  views[path] = url
}

export function backFrom(path: string): string | undefined {
  const from = trail[path]
  return from && (views[from] ?? from)
}
