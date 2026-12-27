// Shared motion constants for the member PWA. Only transform/opacity are animated
// (low-end phones on 4G); components in `components/ui/motion` consume these.
// Critically damped: things settle without a bounce, which read as "hard" on the member screens.
export const spring = { type: 'spring', stiffness: 220, damping: 30 } as const
export const easeSoft = [0.22, 0.8, 0.3, 1] as const
export const PRESS_SCALE = 0.97
/** Progress bars filling from empty. Slower than `spring`, so the fill is seen and not just its end. */
export const barFill = { duration: 0.9, ease: easeSoft, delay: 0.15 } as const

/**
 * One step replacing another inside `AnimatePresence mode="wait"`. The exit is short because the member
 * is waiting for the next step to appear.
 */
export function stepMotion(reduce: boolean | null) {
  return {
    initial: { opacity: 0, x: reduce ? 0 : 16 },
    animate: { opacity: 1, x: 0, transition: { duration: 0.32, ease: easeSoft } },
    exit: { opacity: 0, x: reduce ? 0 : -16, transition: { duration: 0.16 } },
  }
}
