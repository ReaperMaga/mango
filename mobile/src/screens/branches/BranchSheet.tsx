import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { GitOperationKind } from '~/types/ipc'
import { useT } from '@/i18n'
import type { LocalBranch } from '@/remote/gitBatch'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { longAgo } from '@/screens/history/words'
import { makeStyles, space } from '@/theme'
import { Banner, Button, icon, ListRow, ListSection, Sheet, Spinner, Text, TextField } from '@/ui'
import { branchActions, branchMeta, clearable, say, typedName, type BranchActionId, type BranchRow } from './rows'
import { dirOf } from './work'

/** What the sheet shows: a branch's actions, or what takes their place (a name to type, a question). */
export type Ask =
  | { view: 'actions'; row: BranchRow }
  /** `from`: null starts at the commit checked out. */
  | { view: 'new'; from: BranchRow | null }
  | { view: 'rename'; branch: LocalBranch }
  /** `unmerged`: git refused, because commits would be lost. */
  | { view: 'delete'; branch: LocalBranch; unmerged: boolean }
  /** `unmerged`: the ones a first pass skipped. */
  | { view: 'clear'; local: readonly LocalBranch[]; unmerged: readonly LocalBranch[] | null }
  | { view: 'tree'; path: string }

export interface BranchSheetProps {
  ask: Ask | null
  open: boolean
  onClose: () => void
  current: string | null
  operation: GitOperationKind | null
  /** The action under way. */
  doing: string | null
  error: string | null
  onAction: (id: BranchActionId, row: BranchRow) => void
  onName: (name: string) => void
  onConfirm: () => void
}

/** One branch's actions, and the forms and questions of the Branches screen: the desktop popup's flyout and the views in its place. */
export function BranchSheet({ ask, open, onClose, current, operation, doing, error, onAction, onName, onConfirm }: BranchSheetProps) {
  const tr = useT()
  const s = useStyles()
  if (!ask) return null
  const failed = error ? <Banner tone="error" message={error} style={s.error} /> : null

  if (ask.view === 'actions') {
    const { row } = ask
    return (
      <Sheet visible={open} onClose={onClose} title={tr(row.kind === 'local' ? 'm.git.branch' : 'm.git.remoteBranch')}>
        <View style={s.head}>
          <Text variant="code" selectable>{row.b.name}</Text>
          <Text variant="caption" tone="subtle">{branchMeta(row, tr, time => longAgo(time))}</Text>
          {row.b.subject ? <Text variant="caption" tone="muted" numberOfLines={2}>{row.b.subject}</Text> : null}
        </View>
        {branchActions(row, current, operation, tr).map((group, i) => (
          <ListSection key={i} line>
            {group.map(a => (
              <ListRow
                key={a.id}
                title={say(tr, a.label)}
                titleLines={3}
                subtitle={a.why && say(tr, a.why)}
                subtitleLines={2}
                accessory="none"
                destructive={a.id === 'delete'}
                disabled={!!a.why || (!!doing && doing !== a.id)}
                trailing={doing === a.id ? <Spinner size={icon.size} /> : undefined}
                onPress={() => onAction(a.id, row)}
              />
            ))}
          </ListSection>
        ))}
      </Sheet>
    )
  }

  if (ask.view === 'new' || ask.view === 'rename') {
    const renaming = ask.view === 'rename'
    const name = renaming ? ask.branch.name : ask.from?.b.name ?? current ?? 'HEAD'
    return (
      <Sheet visible={open} onClose={onClose} title={tr(renaming ? 'common.actions.rename' : 'git.log.newBranch')}>
        <NameForm
          key={`${ask.view} ${name}`}
          label={tr(renaming ? 'git.branches.renameTitle' : 'git.branches.newFrom', { branch: name })}
          hint={renaming ? undefined : tr('git.branches.createdHint')}
          action={tr(renaming ? 'common.actions.rename' : 'git.branches.create')}
          from={renaming ? name : ''}
          busy={!!doing}
          error={error}
          onDone={onName}
        />
      </Sheet>
    )
  }

  const question = () => {
    if (ask.view === 'delete') {
      const { name, worktree } = ask.branch
      return {
        title: tr('git.branches.deleteAsk', { branch: name }),
        message: ask.unmerged
          ? tr('git.branches.unmergedOne', { name })
          : [tr('git.branches.deleteLocalHint'), worktree ? tr('git.branches.deleteTreeHint', { folder: dirOf(worktree.path) }) : ''].filter(Boolean).join(' '),
        actionLabel: tr(ask.unmerged ? 'git.branches.deleteAnyway' : 'common.actions.delete'),
        keepLabel: tr('common.actions.cancel'),
      }
    }
    if (ask.view === 'tree') {
      return {
        title: tr('m.git.confirmRemoveWorktree'),
        message: tr('m.git.removeWorktreeNote', { path: dirOf(ask.path) }),
        actionLabel: tr('worktrees.end.action'),
      }
    }
    if (ask.unmerged) {
      const n = ask.unmerged.length
      return {
        title: tr('git.branches.clearAnywayAsk', undefined, n),
        message: tr('git.branches.clearLost'),
        actionLabel: tr('git.branches.clearAnyway', { n }),
        keepLabel: tr('git.branches.keepThem'),
      }
    }
    const { go, stay } = clearable(ask.local)
    return {
      title: tr('git.branches.clearAsk', undefined, go.length),
      message: [
        tr('git.branches.clearHint'),
        go.some(b => b.worktree) ? tr('git.branches.clearTrees') : '',
        stay.length ? tr('git.branches.clearKept', { names: stay.map(b => b.name).join(', ') }) : '',
      ].filter(Boolean).join(' '),
      actionLabel: tr('git.branches.clear', { n: go.length }),
      keepLabel: tr('common.actions.cancel'),
    }
  }
  const names = ask.view === 'clear' ? ask.unmerged ?? clearable(ask.local).go : []
  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title={tr(ask.view === 'tree' ? 'worktrees.end.action' : ask.view === 'delete' ? 'm.git.branch' : 'm.git.title')}
    >
      {failed}
      {/* Every branch that would go, before the question. */}
      {names.length
        ? (
            <View style={s.names}>
              {names.map(b => (
                <Text key={b.name} variant="mono" tone="muted">
                  {b.name}
                  {b.worktree ? <Text variant="caption" tone="subtle">{`  ${tr('git.branches.plusTree')}`}</Text> : null}
                </Text>
              ))}
            </View>
          )
        : null}
      <ConfirmBox {...question()} busy={!!doing} onKeep={onClose} onConfirm={onConfirm} />
    </Sheet>
  )
}

function NameForm({ label, hint, action, from, busy, error, onDone }: {
  label: string
  hint?: string
  action: string
  from: string
  busy: boolean
  error: string | null
  onDone: (name: string) => void
}) {
  const s = useStyles()
  const [name, setName] = useState(from)
  // What was wrong with the last name is not wrong with the next one.
  const [stale, setStale] = useState(false)
  useEffect(() => setStale(false), [error, busy])
  const ready = !!name && name !== from
  const done = () => { if (ready && !busy) onDone(name) }
  return (
    <View style={s.form}>
      <TextField
        label={label}
        hint={hint}
        error={stale ? null : error}
        mono
        value={name}
        onChangeText={(text) => { setName(typedName(text)); setStale(true) }}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        autoFocus
        selectTextOnFocus={!!from}
        returnKeyType="done"
        onSubmitEditing={done}
      />
      <Button label={action} variant="primary" block loading={busy} disabled={!ready} onPress={done} />
    </View>
  )
}

const useStyles = makeStyles(() => ({
  head: { gap: space[1], paddingBottom: space[3] },
  error: { marginBottom: space[3] },
  names: { gap: space[1], paddingBottom: space[3] },
  form: { gap: space[4] },
}))
