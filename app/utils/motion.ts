/**
 * Motion for the Web Animations API, which cannot read the CSS duration tokens itself.
 * Mirrors `--dur-*` and `--ease-out` in tokens.css and honours `--motion-scale` (reduced motion).
 */
export const DUR = { fast: 120, med: 220, slow: 420 } as const
export const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)'

/**
 * `--motion-scale` comes from `data-motion` on the root (tokens.css): read the attribute, not the computed
 * style, which would recalculate the styles of a page just changed (a chat switched in) in the middle of it.
 */
export function motionMs(base: number): number {
  return base * (document.documentElement.dataset.motion === 'reduced' ? 0.001 : 1)
}
