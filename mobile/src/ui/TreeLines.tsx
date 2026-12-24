import { Fragment } from 'react'
import { View } from 'react-native'
import type { TreeLine } from '~/utils/treeLines'
import { makeStyles } from '@/theme'
import { edge, icon } from './metrics'

/** The middle of an icon at the level above: where the line of `level` runs. */
export const lineX = (level: number) => edge.start + (level - 1) * edge.level + icon.size / 2
/** From the line to just before the row's own icon. */
const BRANCH = 6

/**
 * The tree lines of one row, drawn inside it: the row is its whole width and `lines` come from the desktop's
 * `treeLines()`. `y` is the middle of the row's first line of text, where the branch meets the icon. From a
 * folder's icon down to its first row the folder itself draws the line (`ListRow`'s `opens`).
 */
export function TreeLines({ lines, y }: { lines: readonly TreeLine[]; y: number }) {
  const s = useStyles()
  return (
    <View style={s.all} pointerEvents="none" aria-hidden>
      {lines.map((l) => {
        const left = lineX(l.level)
        return (
          <Fragment key={l.level}>
            {l.goes
              ? <View style={[s.line, { left, top: 0, bottom: 0 }]} />
              : <View style={[s.end, { left, top: 0, height: y }]} />}
            {l.goes && l.here ? <View style={[s.branch, { left, top: y - 1 }]} /> : null}
          </Fragment>
        )
      })}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  all: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  line: { position: 'absolute', width: 1, backgroundColor: t.colors.lineStrong },
  branch: { position: 'absolute', width: BRANCH, height: 1, backgroundColor: t.colors.lineStrong },
  end: { position: 'absolute', width: BRANCH, borderColor: t.colors.lineStrong, borderLeftWidth: 1, borderBottomWidth: 1, borderBottomLeftRadius: t.radius.xs },
}))
