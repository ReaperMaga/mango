import { useCallback, useEffect, useRef, useState } from 'react'
import type { GitGraphCommit } from '~/types/ipc'
import { FlatList, Keyboard, Platform, RefreshControl, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useStore } from 'zustand'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, ButtonRow, edge, EmptyState, SearchField, Status, Text } from '@/ui'
import { useAndroidKeyboard } from '@/ui/useAndroidKeyboard'
import { useNow } from '@/chat/time'
import { onFilesChanged } from '@/agents/run'
import { backend } from '@/remote'
import { readGraph } from '@/remote/gitBatch/graph'
import { problemText } from '@/run/problem'
import { CommitRow, useCommitRowHeight } from '@/screens/history/CommitRow'
import { createLog, isSearch, listed } from '@/screens/history/log'
import { onHistoryChanged } from '@/screens/history/actions'
import { BranchFilter, useFilterName } from '@/screens/history/BranchFilter'
import { useCommitMenu } from '@/screens/history/CommitMenu'
import { CURRENT_BRANCH } from '@/screens/history/menu'

/** Typing waits this long before it searches; an emptied field shows the history at once. */
const SEARCH_AFTER_MS = 350

/**
 * A project's history: the desktop's Git log (`GitLogPanel.vue`) in a narrow window. The commit graph over all branches,
 * remote branches and tags or over one branch, read page by page; a search is a plain list, as the commits between are
 * missing. A commit's menu opens when it is held, and from its page.
 */
export default function HistoryScreen() {
  const tr = useT()
  const t = useTheme()
  const s = useStyles()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const keyboard = useAndroidKeyboard()
  const now = useNow()
  const rowHeight = useCommitRowHeight()
  const { path = '' } = useLocalSearchParams<{ path: string }>()
  const open = useCallback((hash: string) => {
    Keyboard.dismiss()
    router.push({ pathname: '/commit', params: { path, hash } })
  }, [path, router])
  const [log] = useState(() => createLog(q => readGraph(backend, path, q), open))
  const view = useStore(log.store)
  const [query, setQuery] = useState('')
  const [pulled, setPulled] = useState(false)
  const asked = useRef('')
  const filterName = useFilterName(view.ref, view.branch)
  const { openMenu, sheet, notice } = useCommitMenu(path, open)
  const menu = useCallback((commit: GitGraphCommit) => {
    Keyboard.dismiss()
    openMenu(commit, log.store.getState())
  }, [log, openMenu])

  useEffect(() => {
    void log.load()
    return log.stop
  }, [log])
  useEffect(() => {
    if (query === asked.current) return
    const id = setTimeout(() => {
      asked.current = query
      void log.search(query)
    }, query ? SEARCH_AFTER_MS : 0)
    return () => clearTimeout(id)
  }, [log, query])
  // An agent's turn ended: there may be commits, and branches may have moved.
  useEffect(() => onFilesChanged((p) => { if (p === path || p.startsWith(`${path}/`)) void log.refresh() }), [log, path])
  useEffect(() => onHistoryChanged((p) => { if (p === path) void log.refresh() }), [log, path])

  const refresh = async () => {
    setPulled(true)
    try { await log.refresh() } finally { setPulled(false) }
  }

  const searching = isSearch(view)
  const commits = listed(view)
  const found = commits.length
  const n = `${found}${view.more ? '+' : ''}`
  // "1+" is more than one.
  const plural = view.more ? Math.max(2, found) : found
  const summary = view.phase !== 'ready' || !found || view.hit || !searching
    ? ''
    : view.text && view.author
      ? tr('git.log.foundBoth', { n, text: view.text, author: view.author }, plural)
      : view.text ? tr('git.log.foundText', { n, text: view.text }, plural) : tr('git.log.foundAuthor', { n, author: view.author }, plural)

  const retry = <Button label={tr('common.actions.retry')} size="sm" onPress={() => void log.load()} />
  const showAll = (size?: 'sm') => <Button label={tr('git.log.showAll')} size={size} onPress={() => void log.show(null)} />

  const empty = () => {
    if (view.phase === 'loading') return <Status label={tr('m.tools.reading')} tone="busy" style={s.pad} />
    if (view.phase === 'error') {
      return /is not inside a git repository$/.test(view.error)
        ? <EmptyState title={tr('git.log.notRepo')} />
        : <Banner tone="error" title={tr('git.log.couldNotRead')} message={problemText(view.error, tr)} action={view.ref === null ? retry : <ButtonRow>{retry}{showAll('sm')}</ButtonRow>} style={s.box} />
    }
    if (searching) {
      return (
        <EmptyState
          title={tr('git.log.noMatch')}
          body={tr('m.tools.noCommitMatchHint')}
          action={(
            <ButtonRow style={s.actions}>
              <Button label={tr('m.kit.clearSearch')} onPress={() => setQuery('')} />
              {view.ref === null ? null : showAll()}
            </ButtonRow>
          )}
        />
      )
    }
    if (view.ref !== null) return <EmptyState title={view.ref === CURRENT_BRANCH ? tr('git.noCommits') : tr('git.log.nothingOn', { ref: filterName })} action={showAll()} />
    return <EmptyState title={tr('git.noCommits')} body={tr('git.log.noCommitsHint')} />
  }

  // The filter stays in reach whatever it leaves.
  const bare = view.ref === null && !searching && view.phase !== 'loading' && !found
  const top = bare ? undefined : (
    <View style={s.top}>
      <SearchField label={tr('git.log.searchLabel')} value={query} onChangeText={setQuery} />
      <BranchFilter path={path} value={view.ref} branch={view.branch} known={view.phase === 'ready'} onChange={ref => void log.show(ref)} />
      {view.phase === 'ready' && view.error
        ? <Banner tone="error" title={tr('git.log.couldNotRead')} message={problemText(view.error, tr)} action={<Button label={tr('common.actions.retry')} size="sm" loading={view.refreshing} onPress={() => void log.refresh()} />} />
        : null}
      {summary ? <Text variant="caption" tone="subtle" accessibilityLiveRegion="polite">{summary}</Text> : null}
    </View>
  )

  const foot = view.loadingMore
    ? <Status label={tr('git.log.readingMore')} tone="busy" style={s.pad} />
    : view.moreError
      ? (
          <Banner
            tone="error"
            message={tr('git.log.moreFailed', { error: problemText(view.moreError, tr) })}
            action={<Button label={tr('common.actions.retry')} size="sm" onPress={() => void log.loadMore()} />}
            style={s.box}
          />
        )
      : undefined

  return (
    <View style={[s.screen, keyboard > 0 && { marginBottom: keyboard }]}>
      <Stack.Screen options={{ title: tr('shell.tools.gitLog') }} />
      <FlatList
        data={commits}
        keyExtractor={c => c.hash}
        extraData={view}
        renderItem={({ item, index }) => (
          <CommitRow
            commit={item}
            row={searching ? undefined : view.rows[index]}
            lanes={view.lanes}
            head={item.hash === view.head}
            height={rowHeight(item)}
            now={now}
            onPress={open}
            onMenu={menu}
          />
        )}
        ListHeaderComponent={top}
        ListEmptyComponent={empty()}
        ListFooterComponent={foot}
        // A page that failed waits for the person to ask again.
        onEndReached={() => { if (!view.moreError) void log.loadMore() }}
        onEndReachedThreshold={2}
        contentContainerStyle={{ paddingBottom: (Platform.OS === 'ios' ? 0 : insets.bottom) + space[8] }}
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl refreshing={pulled} onRefresh={refresh} tintColor={t.colors.fgSubtle} colors={[t.colors.accent]} />}
        initialNumToRender={16}
        windowSize={11}
      />
      {notice}
      {sheet}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  top: { paddingHorizontal: edge.start, paddingTop: space[2], paddingBottom: space[2], gap: space[2] },
  actions: { justifyContent: 'center' },
  pad: { paddingHorizontal: edge.start, paddingVertical: space[3] },
  box: { marginHorizontal: edge.start, marginVertical: space[3] },
}))
