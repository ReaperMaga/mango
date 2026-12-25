import { Pressable, View } from 'react-native'
import { useT, type Key } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Checkbox, edge, height, Text, type TextTone } from '@/ui'

export type ChangeKind = 'modified' | 'added' | 'deleted' | 'renamed' | 'copied' | 'untracked' | 'conflicted'

/** One side of a changed file, as the Changes screen lists it. */
export interface ChangeRowFile {
  path: string
  /** For a rename or a copy: where it came from. */
  from?: string
  kind: ChangeKind
  /** Staged and changed again since. */
  partly?: boolean
  additions: number | null
  deletions: number | null
}

/** The letter, its ink and what it stands for, as in the desktop's `GitFileRow.vue`. */
const KIND: Record<ChangeKind, { letter: string; tone: TextTone; word: Key }> = {
  modified: { letter: 'M', tone: 'running', word: 'git.state.modified' },
  added: { letter: 'A', tone: 'done', word: 'git.state.added' },
  untracked: { letter: 'A', tone: 'done', word: 'git.row.untracked' },
  renamed: { letter: 'R', tone: 'done', word: 'git.state.renamed' },
  copied: { letter: 'C', tone: 'done', word: 'git.state.copied' },
  deleted: { letter: 'D', tone: 'error', word: 'git.state.deleted' },
  conflicted: { letter: 'U', tone: 'waiting', word: 'git.row.conflict' },
}

/** A path's file name and its folder; a nested repository ends in a slash. */
export function splitPath(full: string): { name: string; dir: string } {
  const path = full.replace(/\/+$/, '')
  const cut = path.lastIndexOf('/')
  return { name: path.slice(cut + 1), dir: cut > 0 ? path.slice(0, cut) : '' }
}

export interface ChangeRowProps {
  change: ChangeRowFile
  onPress?: () => void
  onLongPress?: () => void
  /** The box before it: ticked when this side is what the next commit takes. Left out, the row has none. */
  staged?: boolean
  onStage?: (on: boolean) => void
  disabled?: boolean
  /** What holding the row offers, for a screen reader. */
  a11yActions?: readonly { id: string; label: string }[]
  onA11yAction?: (id: string) => void
}

/**
 * A changed file, one line (the desktop's `GitFileRow.vue`): its box, the name, its folder cut from the left so the
 * nearest one stays readable, the lines added and removed, and a letter for what happened to it.
 */
export function ChangeRow({ change, onPress, onLongPress, staged = false, onStage, disabled, a11yActions, onA11yAction }: ChangeRowProps) {
  const tr = useT()
  const s = useStyles()
  const { name, dir } = splitPath(change.path)
  const { letter, tone, word } = KIND[change.kind]
  const what = change.from ? tr(change.kind === 'copied' ? 'git.row.copiedFrom' : 'git.renamedFrom', { path: change.from }) : tr(word)
  const said = [
    name, dir, what, change.partly ? tr('git.row.partly') : '',
    change.additions ? tr('m.gitChanges.added', undefined, change.additions) : '',
    change.deletions ? tr('m.gitChanges.removed', undefined, change.deletions) : '',
  ].filter(Boolean).join(', ')
  return (
    <View style={s.row}>
      {onStage
        ? <Checkbox bare label={tr(staged ? 'git.row.unstage' : change.kind === 'conflicted' ? 'git.row.resolve' : 'git.row.stage', { name })} value={staged} disabled={disabled} onChange={onStage} />
        : null}
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        disabled={!onPress && !onLongPress}
        accessibilityRole="button"
        accessibilityLabel={said}
        accessibilityHint={tr(change.kind === 'conflicted' ? 'm.gitChanges.opensConflict' : 'git.row.opensDiff')}
        accessibilityActions={a11yActions?.map(a => ({ name: a.id, label: a.label }))}
        onAccessibilityAction={onA11yAction ? e => onA11yAction(e.nativeEvent.actionName) : undefined}
        style={s.main}
      >
        {({ pressed }) => (
          <>
            {pressed ? <View style={s.pressed} /> : null}
            <View style={s.names}>
              <Text variant="bodySm" numberOfLines={1} ellipsizeMode="middle" style={[s.name, change.kind === 'deleted' && s.deleted]}>{name}</Text>
              {dir ? <Text variant="caption" tone="subtle" numberOfLines={1} ellipsizeMode="head" style={s.dir}>{dir}</Text> : null}
            </View>
            {change.additions || change.deletions
              ? (
                  <Text variant="caption" tone="subtle" tabular numberOfLines={1}>
                    {[change.additions ? `+${change.additions}` : '', change.deletions ? `−${change.deletions}` : ''].filter(Boolean).join(' ')}
                  </Text>
                )
              : null}
            <Text variant="caption" tone={tone} style={s.letter}>{letter}</Text>
          </>
        )}
      </Pressable>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: height.row, paddingLeft: edge.start },
  main: { flex: 1, minWidth: 0, minHeight: height.row, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingRight: edge.start },
  pressed: { position: 'absolute', top: 0, bottom: 0, left: -edge.fill, right: edge.fill, borderRadius: t.radius.sm, borderCurve: 'continuous', backgroundColor: t.colors.bgHover },
  names: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
  name: { flexShrink: 1, minWidth: 0 },
  deleted: { textDecorationLine: 'line-through' },
  // The name takes what it needs first; the folder the rest.
  dir: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  letter: { width: space[3], textAlign: 'center' },
}))
