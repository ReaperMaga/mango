import type { GraphRow } from '~/utils/gitLog'

/** A row of the commit graph as lines and a node: the drawing of the desktop's `GitLogGraph.vue`, at any height. */

const LANE = 12
const PAD = 4
export const RADIUS = 3.5
/** The ring around the checked-out commit. */
export const RING = RADIUS + 2.5
/** More lanes than this are cut off at the side, as in the desktop's narrow log. */
export const MAX_LANES = 8

export const graphWidth = (lanes: number) => PAD * 2 + LANE * Math.min(MAX_LANES, Math.max(1, lanes))
export const laneX = (lane: number) => PAD + lane * LANE + LANE / 2

/**
 * Lines run from exactly the top to exactly the bottom of the row, so they meet the next row's whatever the height
 * (text grows) is. The curves have room of their own: they end at the node, not at the row's middle.
 */
export function graphLines(row: GraphRow, height: number, head: boolean): Array<{ color: number; d: string }> {
  const x = laneX(row.lane)
  const reach = head ? RING : RADIUS
  const end = height / 2 - reach
  const start = height / 2 + reach
  const mid = (start + height) / 2
  return [
    ...row.through.map(t => ({ color: t.color, d: `M${laneX(t.lane)} 0V${height}` })),
    ...row.up.map((u) => {
      const from = laneX(u.from)
      return { color: u.color, d: u.from === row.lane ? `M${x} 0V${end}` : `M${from} 0C${from} ${end * 0.55} ${x} ${end * 0.45} ${x} ${end}` }
    }),
    ...row.down.map((d) => {
      const to = laneX(d.to)
      return { color: d.color, d: d.to === row.lane ? `M${x} ${start}V${height}` : `M${x} ${start}C${x} ${mid} ${to} ${mid} ${to} ${height}` }
    }),
  ]
}
