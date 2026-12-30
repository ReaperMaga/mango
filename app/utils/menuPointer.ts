/**
 * Where the pointer is heading, to tell a move towards an open side menu from one past it (components/model/ModelPicker.vue).
 *
 * Plain TypeScript (tests run in Node).
 */
interface Point { x: number; y: number; t: number }
/** The direction is read from the last few pixels: fewer say nothing, more would hold on to a turn already made. */
const FAR = 8
/** ms without a move after which the way starts anew. */
const STOPPED = 80
/** px a little above or below the menu that still count as towards it. */
const SLACK = 16

export function pointerPath() {
  let points: Point[] = []
  return {
    /** The last event was no move: something scrolled or opened under a resting pointer. */
    still: true,
    /** `byHand`: whether the first event says it moved; there is nothing before it to compare it with. */
    moved(p: Point, byHand: boolean) {
      const was = points.at(-1)
      this.still = was ? was.x === p.x && was.y === p.y : !byHand
      if (was && this.still) return
      if (was && p.t - was.t > STOPPED) points = [was]
      points = [...points.slice(-31), p]
    },
    /** The line it has moved along for the last few pixels, drawn on, meets the box. */
    leadsTo(box: { left: number; top: number; right: number; bottom: number }): boolean {
      const to = points.at(-1)
      if (!to) return false
      const from = points.findLast(p => Math.hypot(to.x - p.x, to.y - p.y) >= FAR) ?? points[0]!
      let enter = 0
      let exit = Infinity
      for (const [start, step, low, high] of [
        [from.x, to.x - from.x, box.left, box.right],
        [from.y, to.y - from.y, box.top - SLACK, box.bottom + SLACK],
      ] as const) {
        if (!step) {
          if (start < low || start > high) return false
          continue
        }
        const a = (low - start) / step
        const b = (high - start) / step
        enter = Math.max(enter, Math.min(a, b))
        exit = Math.min(exit, Math.max(a, b))
      }
      return enter <= exit
    },
  }
}
