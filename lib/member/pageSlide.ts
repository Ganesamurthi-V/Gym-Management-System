/**
 * Moves between two sibling member screens like turning a page: the old one leaves to one side while the
 * new one comes in from the other, and the bottom menu stays put (styles: `data-page-slide` in globals.css).
 *
 * Uses the browser's View Transitions, because the old screen is gone the moment Next.js shows the new one.
 * Phones without them (before Chrome 111 / Safari 18), and members who ask for less motion, get the plain switch.
 */

/** Longest wait for the new screen. The page is frozen meanwhile, so a slow network must not hold it for long. */
const MAX_WAIT_MS = 1200

export function canSlidePages(): boolean {
  return (
    typeof document.startViewTransition === 'function' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** The part of the shell that moves: everything but the bottom menu. */
export function slidingPage(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-member-app] > main')
}

/** Next.js changes the address in the same commit that puts the new screen in the page. */
async function arrivedAt(href: string): Promise<boolean> {
  // A timer, not requestAnimationFrame: frames are paused while the browser waits for the new screen.
  for (const end = Date.now() + MAX_WAIT_MS; Date.now() < end; ) {
    if (window.location.pathname === href) return true
    await new Promise((resolve) => setTimeout(resolve, 16))
  }
  return false
}

/**
 * @param step 1 for the screen on the right, -1 for the one on the left.
 * @param dragged how far (px) the finger has already moved the page; the slide carries on from there.
 */
export function slideToPage(href: string, push: (href: string) => void, step: 1 | -1, dragged = 0): void {
  const root = document.documentElement
  // A second swipe while the first is still sliding.
  if (root.hasAttribute('data-page-slide')) return

  const settle = () => slidingPage()?.style.removeProperty('transform')
  if (!canSlidePages()) {
    settle()
    push(href)
    return
  }

  root.setAttribute('data-page-slide', '')
  root.style.setProperty('--slide-by', `calc(${step * -100}% - ${dragged}px)`)

  const transition = document.startViewTransition(async () => {
    // The old screen is captured by now, finger offset included.
    settle()
    push(href)
    if (!(await arrivedAt(href))) {
      transition.skipTransition()
      return
    }
    // The slide is the entrance: without this the cards would also fade in while they move.
    for (const a of document.getAnimations()) {
      if (a instanceof CSSAnimation && (a.animationName === 'soft-fade' || a.animationName === 'soft-rise')) a.finish()
    }
  })
  // Rejects when the slide is skipped (a slow network, the app sent to the background): nothing to do.
  transition.ready.catch(() => {})
  void transition.finished.catch(() => {}).then(() => {
    root.removeAttribute('data-page-slide')
    root.style.removeProperty('--slide-by')
  })
}
