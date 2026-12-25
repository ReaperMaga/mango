import { memo } from 'react'
import { Pressable, View, type AccessibilityActionEvent } from 'react-native'
import type { GitGraphCommit } from '~/types/ipc'
import type { GraphRow } from '~/utils/gitLog'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { DRAWN, edge, height, icon, Text } from '@/ui'
import { useTextGrowth } from '@/ui/metrics'
import { CommitGraph } from './CommitGraph'
import { graphWidth } from './graph'
import { Refs } from './Refs'
import { longAgo, refsWords } from './words'

/** How high a commit's row is at the person's text size. Known before it is drawn, so its graph runs from edge to edge and meets the next row's. */
export function useCommitRowHeight(): (commit: GitGraphCommit) => number {
  const t = useTheme()
  const grow = useTextGrowth()
  const second = t.type.caption.lineHeight * grow
  const plain = Math.max(height.row2, Math.ceil(t.type.bodySm.lineHeight * grow + second + space[4]))
  const marked = plain + Math.ceil(Math.max(second, icon.small)) + MARKS_GAP
  return c => (c.refs.length ? marked : plain)
}

const MARKS_GAP = 2

export interface CommitRowProps {
  commit: GitGraphCommit
  /** Its row of the graph; none in a list of search results. */
  row?: GraphRow
  lanes: number
  head: boolean
  height: number
  now: number
  onPress: (hash: string) => void
  /** Held, or a screen reader's action: what can be done to it. */
  onMenu: (commit: GitGraphCommit) => void
}

/** A commit of the history, the desktop's row in a narrow window: the graph, what it says, who and when, and a line for its marks when it has any. */
export const CommitRow = memo(function CommitRow({ commit: c, row, lanes, head, height: h, now, onPress, onMenu }: CommitRowProps) {
  const tr = useT()
  const s = useStyles()
  const merge = c.parents.length > 1
  const subject = c.subject || tr('git.noMessage')
  const age = longAgo(c.time, now)
  return (
    <Pressable
      onPress={() => onPress(c.hash)}
      onLongPress={() => onMenu(c)}
      accessibilityActions={[{ name: 'menu', label: tr('git.log.moreActionsFor', { commit: c.shortHash }) }]}
      onAccessibilityAction={(e: AccessibilityActionEvent) => { if (e.nativeEvent.actionName === 'menu') onMenu(c) }}
      accessibilityRole="button"
      accessibilityLabel={[subject, c.author, age, ...refsWords(c.refs, tr), merge ? tr('git.log.mergeCommit') : ''].filter(Boolean).join(', ')}
      style={[s.row, { height: h }]}
    >
      {({ pressed }) => (
        <>
          {pressed ? <View style={s.pressed} /> : null}
          {row ? <View style={s.graph} {...DRAWN}><CommitGraph row={row} width={graphWidth(lanes)} height={h} merge={merge} head={head} /></View> : null}
          <View style={s.text}>
            <Text variant="bodySm" tone={merge ? 'muted' : 'fg'} numberOfLines={1}>{subject}</Text>
            <View style={s.second}>
              <Text variant="caption" tone="subtle" numberOfLines={1} style={s.who}>{c.author}</Text>
              <Text variant="caption" tone="subtle" numberOfLines={1} style={s.age}>{c.author ? `· ${age}` : age}</Text>
            </View>
            {c.refs.length ? <Refs refs={c.refs} max={2} /> : null}
          </View>
        </>
      )}
    </Pressable>
  )
})

const useStyles = makeStyles(t => ({
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: edge.start },
  pressed: { position: 'absolute', top: 0, bottom: 0, left: edge.fill, right: edge.fill, borderRadius: t.radius.sm, borderCurve: 'continuous', backgroundColor: t.colors.bgHover },
  graph: { marginLeft: edge.fill, marginRight: -edge.fill },
  text: { flex: 1, minWidth: 0, paddingLeft: edge.start },
  second: { flexDirection: 'row', alignItems: 'center' },
  who: { flexShrink: 1 },
  age: { flexShrink: 0, marginLeft: space[1] },
}))
