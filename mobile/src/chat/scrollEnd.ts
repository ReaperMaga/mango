/**
 * Where a chat's list is relative to its end, for following new output and for the button that
 * jumps back down. Plain numbers in, so it runs in Node.
 */

/** Within this many points of the end counts as "at the bottom": new output keeps it in view. */
export const STICK = 80

/** Further than this from the end, the way back down is offered. A little over a thumb's scroll, not a whole screen. */
export const AWAY = 200

export interface ScrollMetrics {
  contentOffset: { y: number }
  contentSize: { height: number }
  layoutMeasurement: { height: number }
}

/** How far the visible part ends above the end of the content (never negative). */
export const distanceFromEnd = (m: ScrollMetrics): number =>
  Math.max(0, m.contentSize.height - m.contentOffset.y - m.layoutMeasurement.height)

export const atEnd = (m: ScrollMetrics): boolean => distanceFromEnd(m) < STICK
export const awayFromEnd = (m: ScrollMetrics): boolean => distanceFromEnd(m) > AWAY
