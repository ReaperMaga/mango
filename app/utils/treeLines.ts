/**
 * The lines of a tree drawn as flat rows: from under a folder down to the last thing in it, with a branch to each row.
 * Each level is 16px further in. `UiTreeLines` draws what these work out.
 */
export interface TreeLine {
  /** Which level the line belongs to, from 1. */
  level: number
  /** The line runs on below this row. */
  goes: boolean
  /** The branch to this row starts here. */
  here: boolean
  /** This row is the first thing in its folder: its line reaches up under the folder's icon. */
  first: boolean
}

/** The lines of every row, given how deep each one is, in order (0 = the top, without lines). */
export function treeLines(depths: readonly number[]): TreeLine[][] {
  const out: TreeLine[][] = new Array(depths.length)
  // Walking up from the end: at which levels something still follows below.
  let open: boolean[] = []
  for (let i = depths.length - 1; i >= 0; i--) {
    const depth = depths[i]!
    const lines: TreeLine[] = []
    for (let level = 1; level <= depth; level++) {
      const goes = !!open[level]
      const here = level === depth
      if (goes || here) lines.push({ level, goes, here, first: here && (depths[i - 1] ?? 0) < level })
    }
    out[i] = lines
    open = open.slice(0, depth + 1)
    if (depth > 0) open[depth] = true
  }
  return out
}

const seen = new Map<string, TreeLine[]>()
/** The same lines are the same array each time, so a row whose lines did not change does not render again. */
export function sharedLines(lines: TreeLine[]): TreeLine[] {
  const key = lines.map(l => `${l.level}${l.goes ? 'g' : ''}${l.here ? 'h' : ''}${l.first ? 'f' : ''}`).join()
  const known = seen.get(key)
  if (known) return known
  seen.set(key, lines)
  return lines
}
