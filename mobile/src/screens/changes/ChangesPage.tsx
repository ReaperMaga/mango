import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, KeyboardAvoidingView, Platform, RefreshControl, View } from 'react-native'
import { Stack, useFocusEffect, useRouter } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { Ellipsis, Plus, Undo2 } from 'lucide-react-native'
import { onFilesChanged } from '@/agents/run'
import { ChangeRow, splitPath } from '@/chat/ChangeRow'
import { useT } from '@/i18n'
import type { StoppedOperation } from '@/remote/gitBatch'
import { ActionDock } from '@/screens/ActionDock'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { useConflictSheet, type RunStep } from '@/screens/ConflictSheet'
import { MergeBanner } from '@/screens/MergeBanner'
import { projectName } from '@/screens/names'
import { ScreenScroll } from '@/screens/Screen'
import { useCommitDrafts } from '@/state/commitDrafts'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, Checkbox, edge, EmptyState, haptic, icon, IconButton, ListRow, ListSection, SearchField, Sheet, Spinner, Text } from '@/ui'
import { Gutter } from '@/ui/metrics'
import { changes, useFolder } from '.'
import { CommitBox } from './CommitBox'
import { FileMenu } from './FileMenu'
import { useOpenRequest } from './OpenRequest'
import { discardable, sections, type Row } from './rows'

type Section = 'conflicts' | Row['side']
type Item = { key: string; head: Section; rows: Row[] } | { key: string; row: Row }
const NAME = { conflicts: 'm.gitChanges.conflicts', staged: 'm.gitChanges.staged', changes: 'git.changes' } as const
const GUTTER = { side: edge.start, top: 0 }

/**
 * A folder's changes (the desktop's `GitPanel.vue`): the branch, what is staged and what is not, each file with a box
 * that moves it over, and one box at the foot to commit. A file staged and changed again since is in both lists. A merge
 * or rebase that waits half way stands on top, its conflicts first among the files. `chat`: the one it was opened from,
 * which a pull request opened here is linked to.
 */
export function ChangesPage({ path, chat }: { path: string; chat: string }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const headerHeight = useHeaderHeight()
  const { known, error, busy, notice, pending } = useFolder(path)
  /** Counts up when the folder is looked at again: its remotes may have changed too. */
  const [looks, setLooks] = useState(0)
  const request = useOpenRequest(path, chat, known ? [looks, known.oid, known.branch, known.upstream].join('\n') : null)
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')
  /** The row whose menu is open, kept while the sheet slides away. */
  const [held, setHeld] = useState<Row | null>(null)
  const [holding, setHolding] = useState(false)
  const [menu, setMenu] = useState<'rows' | 'discard' | null>(null)

  /** Undefined until it was read. A merge brings its message and is finished with the commit box; the others make their own commits. */
  const [operation, setOperation] = useState<StoppedOperation | null>()

  const read = useCallback(() => {
    setLooks(n => n + 1)
    return changes.refresh(path)
  }, [path])
  useFocusEffect(useCallback(() => { void read() }, [read]))
  useEffect(() => onFilesChanged((p) => { if (p === path || p.startsWith(`${path}/`)) void read() }), [path, read])
  const refresh = async () => {
    setRefreshing(true)
    try { await read() } finally { setRefreshing(false) }
  }

  const merging = operation?.kind === 'merge'
  const offered = operation === undefined ? undefined : merging ? operation!.message : null
  useEffect(() => {
    if (offered !== undefined) void useCommitDrafts.getState().load().then(() => useCommitDrafts.getState().offer(path, offered))
  }, [path, offered])
  const drafted = useCommitDrafts(d => !!d.drafts[path])

  const stuck = useMemo(() => known?.files.filter(f => f.conflicted).map(f => f.path) ?? [], [known])
  // The banner looks again when git did something here: a commit, an abort, the last conflict resolved.
  const settled = useRef('')
  if (known && !pending.length) settled.current = [known.oid, known.branch, ...stuck].join('\n')
  const runStep = useCallback<RunStep>(work => changes.step(path, work), [path])
  const conflict = useConflictSheet({ path, operation: operation ?? null, files: stuck, runStep })

  const list = useMemo(() => (known ? sections(known, query) : null), [known, query])
  const items = useMemo((): Item[] => (list
    ? (['conflicts', 'staged', 'changes'] as const).flatMap(side => (list[side].length
        ? [{ key: side, head: side, rows: list[side] }, ...list[side].map(row => ({ key: `${side}:${row.path}`, row }))]
        : []))
    : []), [list])

  const header = (action?: () => void) => (
    <Stack.Screen
      options={{
        title: tr('git.changes'),
        headerBackTitle: projectName(path),
        headerRight: action ? () => <IconButton icon={Ellipsis} label={tr('m.gitChanges.menu')} onPress={action} /> : undefined,
      }}
    />
  )

  if (!known || !list) {
    return (
      <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
        {header()}
        {known === null
          ? <EmptyState title={tr('git.panel.notRepo', { name: projectName(path) })} />
          : error
            ? <Banner tone="error" title={tr('git.panel.couldNotRead')} message={error} action={<Button label={tr('common.actions.retry')} size="sm" loading={refreshing} onPress={() => void refresh()} />} />
            : <View style={s.loading}><Spinner size={icon.size} label={tr('git.panel.readingRepo')} /></View>}
      </ScreenScroll>
    )
  }

  const { branch, upstream, ahead, behind, oid } = known
  const { staged, changes: unstaged } = list.all
  const conflicts = stuck.length
  const losing = discardable(unstaged)
  const newFiles = losing.filter(f => f.worktree === '?').length
  const clean = !staged.length && !unstaged.length
  const locked = busy === 'commit' || busy === 'step'
  /** Until the operation was read, conflicts say that something else than a plain commit may be due. */
  const commits = (operation ? merging : operation === null || !conflicts) && (!clean || drafted || merging)
  const openDiff = (row: Row) => router.push({ pathname: '/diff', params: { path, file: row.path, staged: row.side === 'staged' ? '1' : '0' } })
  const hold = (row: Row) => {
    haptic('select')
    if (row.kind === 'conflicted') return conflict.show(row.path)
    setHeld(row)
    setHolding(true)
  }
  /** A section's box: every file of it in view. */
  const move = (side: Row['side'], rows: Row[]) => void changes.mark(path, side === 'staged' ? 'unstage' : 'stage', rows.map(r => r.path), !query.trim())
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }

  const head = (
    <View style={s.head}>
      <MergeBanner
        path={path}
        conflicts={stuck}
        version={settled.current}
        runStep={runStep}
        onRead={setOperation}
        onChanged={(text, failed) => { if (text) changes.say(path, { tone: failed ? 'error' : 'info', text }) }}
      />
      <View style={s.branch}>
        <View style={s.where}>
          <Text variant={branch ? 'code' : 'bodySm'} numberOfLines={1} ellipsizeMode="middle" selectable>{branch ?? tr('m.git.detached')}</Text>
          {branch
            ? upstream
              ? <Text variant="caption" tone="subtle" tabular accessibilityLabel={tr('m.gitChanges.counts', { ahead, behind })}>↑{ahead} ↓{behind}</Text>
              : <Text variant="caption" tone="subtle">{tr('git.branches.notPublished')}</Text>
            : null}
        </View>
        <Button
          label={tr(upstream || !branch ? 'git.branches.push' : 'git.branches.publish')}
          size="sm"
          loading={busy === 'push'}
          disabled={!!busy || request.opening || !branch || !oid || (!!upstream && !ahead)}
          onPress={() => void changes.push(path).then(ok => haptic(ok ? 'success' : 'warning'))}
        />
      </View>
      {clean ? null : <SearchField label={tr('git.panel.filterFiles')} value={query} onChangeText={setQuery} />}
    </View>
  )

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'web' ? undefined : 'padding'} keyboardVerticalOffset={headerHeight}>
      {header(clean ? undefined : () => setMenu('rows'))}
      <Gutter.Provider value={GUTTER}>
        <FlatList
          style={s.list}
          data={items}
          keyExtractor={item => item.key}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          initialNumToRender={20}
          contentContainerStyle={s.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.colors.fgSubtle} colors={[t.colors.accent]} />}
          ListHeaderComponent={head}
          ListEmptyComponent={clean
            ? <EmptyState title={tr('git.panel.noChanges')} body={!oid ? tr('git.noCommits') : ahead ? tr('m.gitChanges.waiting', undefined, ahead) : tr('m.gitChanges.clean')} />
            : <EmptyState title={tr('shell.menu.noMatches')} />}
          ListFooterComponent={oid && !operation ? <View style={s.foot}>{request.row(branch, !!busy)}</View> : undefined}
          renderItem={({ item }) => {
            if ('head' in item) {
              const { head: section, rows } = item
              const label = tr(NAME[section])
              return (
                <ListSection
                  title={label}
                  line={item !== items[0]}
                  aside={<Text variant="caption" tone="subtle" tabular>{rows.length}</Text>}
                  // Each conflict waits for a press of its own.
                  lead={section === 'conflicts'
                    ? undefined
                    : (
                        <Checkbox
                          bare
                          label={tr(section === 'staged' ? 'git.panel.unstageGroup' : 'git.panel.stageGroup', { group: label })}
                          value={section === 'staged'}
                          disabled={locked}
                          onChange={() => move(section, rows)}
                          style={s.headBox}
                        />
                      )}
                >
                  {null}
                </ListSection>
              )
            }
            const { row } = item
            return (
              <View style={s.row}>
                <ChangeRow
                  change={row}
                  staged={row.side === 'staged'}
                  disabled={locked}
                  onStage={on => (row.kind === 'conflicted' ? conflict.resolve(row.path) : void changes.mark(path, on ? 'stage' : 'unstage', [row.path]))}
                  onPress={() => (row.kind === 'conflicted' ? conflict.show(row.path) : openDiff(row))}
                  onLongPress={() => hold(row)}
                  a11yActions={[{ id: 'menu', label: tr('git.row.actions', { name: splitPath(row.path).name }) }]}
                  onA11yAction={() => hold(row)}
                />
              </View>
            )
          }}
        />
      </Gutter.Provider>
      {error || notice || request.banner
        ? (
            <ActionDock last={!commits}>
              {error ? <Banner tone="error" title={tr('git.panel.couldNotRefresh')} message={error} action={<Button label={tr('common.actions.retry')} size="sm" onPress={() => void refresh()} />} /> : null}
              {notice ? <Banner tone={notice.tone} title={notice.title} message={notice.text} onDismiss={() => changes.say(path, null)} /> : null}
              {request.banner}
            </ActionDock>
          )
        : null}
      {commits
        ? (
            <CommitBox
              path={path}
              staged={staged.length}
              unstaged={unstaged.length}
              conflicts={conflicts}
              hidden={list.hiddenCommitFiles}
              hasCommit={!!oid}
              merging={merging}
              busy={busy}
              canPush={!!branch && !request.opening}
            />
          )
        : null}
      {conflict.sheet}
      <FileMenu path={path} row={held} visible={holding} onClose={() => setHolding(false)} onDiff={() => { if (held) openDiff(held) }} />
      <Sheet visible={!!menu} onClose={() => setMenu(null)} title={tr('git.changes')}>
        {menu === 'discard'
          ? (
              <ConfirmBox
                title={tr('git.panel.discardAllTitle')}
                message={[tr('git.panel.discardAsk', undefined, losing.length), newFiles ? tr('git.panel.newFilesDeleted', undefined, newFiles) : '', tr('git.panel.cantUndo')].filter(Boolean).join(' ')}
                keepLabel={tr('git.row.keep')}
                actionLabel={tr('git.panel.discardAll')}
                onKeep={() => setMenu('rows')}
                onConfirm={() => { setMenu(null); void changes.mark(path, 'discard', losing.map(f => f.path)) }}
              />
            )
          : (
              <ListSection>
                <ListRow
                  title={tr('git.panel.stageAll')}
                  leading={<Plus {...gray} />}
                  accessory="none"
                  disabled={locked || unstaged.length === conflicts}
                  onPress={() => { setMenu(null); void changes.mark(path, 'stage', unstaged.filter(f => !f.conflicted).map(f => f.path), true) }}
                />
                <ListRow
                  title={tr('git.panel.discardAllItem')}
                  // It would take files that are not on the screen.
                  subtitle={query.trim() ? tr('m.gitChanges.clearFilter') : undefined}
                  destructive
                  leading={<Undo2 {...gray} />}
                  accessory="none"
                  disabled={locked || !losing.length || !!query.trim()}
                  onPress={() => { haptic('warning'); setMenu('discard') }}
                />
              </ListSection>
            )}
      </Sheet>
    </KeyboardAvoidingView>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  list: { flex: 1 },
  content: { paddingHorizontal: edge.start, paddingTop: space[2], paddingBottom: space[6] },
  loading: { paddingVertical: space[8], alignItems: 'center' },
  head: { gap: space[3], paddingBottom: space[2] },
  branch: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  where: { flex: 1, minWidth: 0 },
  // Rows run edge to edge, past the body's own space.
  row: { marginHorizontal: -edge.start },
  // On the boxes of the rows under it.
  headBox: { alignSelf: 'flex-start' },
  foot: { paddingTop: space[2] },
}))
