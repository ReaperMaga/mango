import { useRef, useState, type ComponentRef } from 'react'
import { View, type TextInput } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CloudUpload, Ellipsis, GitCommitHorizontal } from 'lucide-react-native'
import { useT } from '@/i18n'
import { useCommitDrafts } from '@/state/commitDrafts'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, edge, haptic, icon, IconButton, line, ListRow, ListSection, Sheet, Text, TextField } from '@/ui'
import { changes } from '.'
import type { FolderState } from './folder'

export interface CommitBoxProps {
  path: string
  /** Files staged, and files changed but not staged. */
  staged: number
  unstaged: number
  conflicts: number
  /** The filter hides a file the next commit would take. */
  hidden: boolean
  /** There is a commit to add to. */
  hasCommit: boolean
  /** A merge waits for its commit, which may be one without a staged file. */
  merging: boolean
  busy: FolderState['busy']
  /** On a branch, so there is somewhere to push to. */
  canPush: boolean
}

/**
 * The one box at the foot of Changes (the desktop's commit form): the message, and Commit. It takes what is staged, or
 * says "Commit all" where nothing is. Committing with a push, and adding to the last commit, are behind its last button.
 */
export function CommitBox({ path, staged, unstaged, conflicts, hidden, hasCommit, merging, busy, canPush }: CommitBoxProps) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const message = useCommitDrafts(d => d.drafts[path] ?? '')
  const field = useRef<ComponentRef<typeof TextInput>>(null)
  const [menu, setMenu] = useState(false)
  const all = !staged && unstaged > 0
  /** Everything but a message: the button is on, and without a message it leads to the field. */
  const ready = !hidden && !busy && !conflicts && (staged > 0 || unstaged > 0 || merging)
  const amends = !hidden && !busy && !conflicts && !merging && hasCommit

  const commit = (push = false) => {
    setMenu(false)
    if (!message.trim()) { field.current?.focus(); return }
    void changes.commit(path, { message, all, push }, () => useCommitDrafts.getState().committed(path, message)).then(ok => haptic(ok ? 'success' : 'warning'))
  }
  const amend = () => {
    setMenu(false)
    void changes.commit(path, { message, amend: true }, () => useCommitDrafts.getState().committed(path, message)).then(ok => haptic(ok ? 'success' : 'warning'))
  }

  const hint = conflicts ? tr('git.panel.resolveConflicts', undefined, conflicts) : hidden ? tr('git.panel.clearBeforeCommit') : ''
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  return (
    <View style={[s.box, { paddingBottom: Math.max(insets.bottom, space[3]) }]}>
      {hint || merging
        ? <Text variant="caption" tone={hint ? 'waiting' : 'muted'} accessibilityLiveRegion="polite">{hint || tr('git.merge.commitHint')}</Text>
        : null}
      <TextField
        ref={field}
        value={message}
        onChangeText={text => useCommitDrafts.getState().set(path, text)}
        accessibilityLabel={tr('shell.vcs.git.message')}
        placeholder={tr('shell.vcs.git.message')}
        editable={busy !== 'commit'}
        multiline
        style={s.field}
      />
      <View style={s.buttons}>
        <Button
          label={all ? tr('shell.vcs.git.commitAll') : staged ? tr('git.panel.commitFiles', undefined, staged) : tr('shell.vcs.git.commit')}
          variant="primary"
          loading={busy === 'commit'}
          disabled={!ready}
          accessibilityHint={message.trim() ? undefined : tr('git.panel.needMessage')}
          onPress={() => commit()}
          style={s.commit}
        />
        <IconButton icon={Ellipsis} label={tr('git.panel.moreCommit')} disabled={!!busy} onPress={() => setMenu(true)} />
      </View>
      <Sheet visible={menu} onClose={() => setMenu(false)} title={tr('git.panel.moreCommit')}>
        <ListSection>
          <ListRow
            title={tr(all ? 'git.panel.commitAllPush' : 'git.panel.commitPush')}
            subtitle={message.trim() ? undefined : tr('git.panel.needMessage')}
            leading={<CloudUpload {...gray} />}
            accessory="none"
            disabled={!ready || !message.trim() || !canPush}
            onPress={() => commit(true)}
          />
          <ListRow
            title={tr('git.panel.amend')}
            subtitle={tr(message.trim() ? 'git.panel.amendReplace' : 'git.panel.amendKeep')}
            subtitleLines={2}
            leading={<GitCommitHorizontal {...gray} />}
            accessory="none"
            disabled={!amends}
            onPress={amend}
          />
        </ListSection>
      </Sheet>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  box: { gap: space[2], paddingHorizontal: edge.start, paddingTop: space[3], borderTopWidth: line.hair, borderTopColor: t.colors.line },
  // A long message scrolls inside the field, so the files stay in view.
  field: { maxHeight: 160 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  commit: { flex: 1 },
}))
