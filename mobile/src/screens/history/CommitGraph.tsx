import { memo } from 'react'
import Svg, { Circle, Path } from 'react-native-svg'
import type { GraphRow } from '~/utils/gitLog'
import { useTheme, type Colors } from '@/theme'
import { graphLines, laneX, RADIUS, RING } from './graph'

/** The desktop's lane colors: the accent first, then the file-type tints. Lines and nodes only, never text. */
const LANES = ['accentInk', 'fileOrange', 'fileGreen', 'filePurple', 'fileYellow'] as const satisfies readonly (keyof Colors)[]
const LINE = 1.6
const NODE = 1.5
const HEAD = 1.25

/** One row of the commit graph, after the desktop's `GitLogGraph.vue`: the lanes passing by and the commit's node. Only drawn: the row's words say the rest. */
export const CommitGraph = memo(function CommitGraph({ row, width, height, merge, head }: { row: GraphRow; width: number; height: number; merge: boolean; head: boolean }) {
  const t = useTheme()
  const ink = (color: number) => t.colors[LANES[color % LANES.length]!]
  const x = laneX(row.lane)
  const y = height / 2
  return (
    <Svg width={width} height={height}>
      {graphLines(row, height, head).map((l, i) => <Path key={i} d={l.d} fill="none" stroke={ink(l.color)} strokeWidth={LINE} />)}
      {merge
        ? <Circle cx={x} cy={y} r={RADIUS - 0.5} fill="none" stroke={ink(row.color)} strokeWidth={NODE} />
        : <Circle cx={x} cy={y} r={RADIUS} fill={ink(row.color)} />}
      {head ? <Circle cx={x} cy={y} r={RING} fill="none" stroke={ink(row.color)} strokeWidth={HEAD} opacity={0.6} /> : null}
    </Svg>
  )
})
