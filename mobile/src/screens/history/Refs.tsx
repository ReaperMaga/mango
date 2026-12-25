import { View } from 'react-native'
import { Cloud, GitBranch, GitCommitHorizontal, Tag } from 'lucide-react-native'
import type { GitRef } from '~/types/ipc'
import { sortGitRefs } from '~/utils/gitLog'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { icon, Text } from '@/ui'
import { refWords } from './words'

const ICONS = { head: GitCommitHorizontal, branch: GitBranch, remote: Cloud, tag: Tag }

/**
 * The branches, remote branches and tags on a commit as quiet marks, the checked-out branch first and in full ink
 * (the desktop's `GitLogRefs.vue`). With `max` on one line, the rest as "+2"; without, each as long as it is.
 */
export function Refs({ refs, max }: { refs: readonly GitRef[]; max?: number }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const sorted = sortGitRefs(refs)
  const shown = max ? sorted.slice(0, max) : sorted
  const rest = sorted.length - shown.length
  return (
    <View style={[s.refs, max ? s.line : s.wrap]}>
      {shown.map((r, i) => {
        const Icon = ICONS[r.kind]
        return (
          <View key={`${r.kind}:${r.name}`} style={[s.one, !!max && i > 0 && s.gives]} accessible={!max} accessibilityLabel={max ? undefined : refWords(r, tr)}>
            <View style={s.icon}><Icon size={icon.small} strokeWidth={icon.stroke} color={r.current ? t.colors.fg : t.colors.fgSubtle} /></View>
            <Text variant="caption" tone={r.current ? 'fg' : 'subtle'} numberOfLines={max ? 1 : undefined} style={s.name}>{r.name}</Text>
          </View>
        )
      })}
      {rest > 0 ? <Text variant="caption" tone="subtle" tabular>{`+${rest}`}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(() => ({
  refs: { flexDirection: 'row', alignItems: 'center' },
  line: { gap: space[3], marginTop: 2 },
  wrap: { flexWrap: 'wrap', columnGap: space[3], rowGap: space[1] },
  one: { flexDirection: 'row', alignItems: 'center', gap: space[1], flexShrink: 1, minWidth: 0 },
  // The checked-out branch keeps its name for longest.
  gives: { flexShrink: 4 },
  icon: { flexShrink: 0 },
  name: { flexShrink: 1 },
}))
