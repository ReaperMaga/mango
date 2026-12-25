import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFocusEffect, useRouter } from 'expo-router'
import { Trash2 } from 'lucide-react-native'
import type { GitOperationKind } from '~/types/ipc'
import { worktreeName } from '~/utils/worktrees'
import { onFilesChanged } from '@/agents/run'
import { useT } from '@/i18n'
import { backend, type GitWorktree } from '@/remote'
import {
  checkoutBranch, checkoutRemote, ConflictsError, createBranch, fetchRemote, listBranches, mergeBranch, pullBranch, rebaseOnto, renameBranch,
  switchAndPull, UnmergedError, type BranchList,
} from '@/remote/gitBatch'
import { problemText } from '@/run/problem'
import { BranchSheet, type Ask } from '@/screens/branches/BranchSheet'
import { branchLine, clearable, clearedText, hereActions, matches, resultLines, say, type BranchActionId, type BranchRow, type HereId } from '@/screens/branches/rows'
import { clearBranches, dirOf, forgetWorktree, needFree, needFreeTree, removeBranch } from '@/screens/branches/work'
import { MergeBanner } from '@/screens/MergeBanner'
import { messageOf } from '@/screens/names'
import { ScreenScroll } from '@/screens/Screen'
import { makeStyles, space } from '@/theme'
import { Banner, Button, edge, EmptyState, haptic, icon, IconButton, ListRow, ListSection, SearchField, Spinner, Status, Text } from '@/ui'

/** Rows of a group drawn at once: a repository can have thousands of remote branches. */
const PAGE = 100

/**
 * A repository's branches: the desktop's branch popup (`GitBranchPopup.vue`) as a screen. What can be done with the branch
 * checked out, then every branch by name, each with a sheet of its own actions, and the worktrees. A merge or rebase that
 * stopped stands on top. `base`: the branch a merged pull request went into, to switch to and pull.
 */
export function GitTool({ path, base }: { path: string; base: string }) {
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const [list, setList] = useState<BranchList | null>(null)
  const [trees, setTrees] = useState<GitWorktree[]>([])
  const [readError, setReadError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')
  const [folded, setFolded] = useState({ local: false, remote: true })
  const [shown, setShown] = useState({ local: PAGE, remote: PAGE })
  const [operation, setOperation] = useState<GitOperationKind | null>(null)
  /** Counts up when the banner has to look again. */
  const [version, setVersion] = useState(0)
  /** Counts up when something stopped on conflicts: the page starts over at its top, where the banner is. */
  const [stops, setStops] = useState(0)
  const [baseDone, setBaseDone] = useState(false)

  const [doing, setDoing] = useState<string | null>(null)
  /** What the last action said, or why it failed. */
  const [said, setSaid] = useState<{ text: string; failed: boolean } | null>(null)
  /** Kept while the sheet slides away. */
  const [ask, setAsk] = useState<Ask | null>(null)
  const [open, setOpen] = useState(false)
  const [sheetError, setSheetError] = useState<string | null>(null)
  const isOpen = useRef(false)
  isOpen.current = open
  const running = useRef(false)

  const reason = useCallback((e: unknown) => problemText(messageOf(e).trim(), tr), [tr])

  /* ---------- reading ---------- */

  const asked = useRef(0)
  const load = useCallback(async () => {
    const mine = ++asked.current
    try {
      const [branches, { worktrees }] = await Promise.all([listBranches(backend, path), backend.gitWorktrees(path)])
      if (asked.current !== mine) return
      setList(branches)
      setTrees(worktrees)
      setReadError('')
    } catch (e) {
      if (asked.current === mine) setReadError(messageOf(e))
    }
  }, [path])
  const reload = useCallback(() => {
    setVersion(n => n + 1)
    return load()
  }, [load])
  useFocusEffect(useCallback(() => { void load() }, [load]))
  // An agent's turn ended: it may have committed, or switched.
  useEffect(() => onFilesChanged((p) => { if (p === path || p.startsWith(`${path}/`)) void load() }), [path, load])
  const refresh = async () => {
    setRefreshing(true)
    try { await reload() } finally { setRefreshing(false) }
  }

  /* ---------- running things ---------- */

  const show = (next: Ask) => {
    setAsk(next)
    setSheetError(null)
    setOpen(true)
  }

  /**
   * Run one action, say what it said and read everything again. `work` resolves with a sentence, or with false to stay in
   * the sheet. In a form or a question (`inSheet`) a failure stands there, so it can be tried again.
   */
  const run = async (id: string, work: () => Promise<string | void | false>, inSheet = false) => {
    if (running.current) return
    running.current = true
    setDoing(id)
    setSaid(null)
    setSheetError(null)
    try {
      const text = await work()
      if (text !== false) {
        setOpen(false)
        haptic('success')
        if (text) setSaid({ text, failed: false })
      }
    } catch (e) {
      haptic('warning')
      if (e instanceof ConflictsError) {
        setOpen(false)
        // The banner names the files and the ways out.
        setSaid({ text: resultLines(e.message).title, failed: true })
        setStops(n => n + 1)
      } else if (inSheet && isOpen.current) setSheetError(reason(e))
      else {
        setOpen(false)
        setSaid({ text: reason(e), failed: true })
      }
    } finally {
      running.current = false
      setDoing(null)
      void reload()
    }
  }
  /** One that changes the folder: never while a chat works in it. */
  const change = (id: string, work: () => Promise<string | void | false>, inSheet = false) =>
    run(id, () => { needFree(path, tr); return work() }, inSheet)

  const here = (id: HereId) => {
    if (id === 'update') void change(id, () => pullBranch(backend, path))
    // Neither touches a file here.
    else if (id === 'fetch') void run(id, () => fetchRemote(backend, path))
    else if (id === 'push') void run(id, () => backend.gitPush(path))
    else if (!running.current) show({ view: 'new', from: null })
  }

  const act = (id: BranchActionId, row: BranchRow) => {
    if (running.current) return
    const { name } = row.b
    const local = row.kind === 'local' ? row.b : null
    switch (id) {
      case 'goToTree':
        setOpen(false)
        router.push({ pathname: '/project', params: { path: local!.worktree!.path } })
        break
      case 'checkout':
        void change(id, async () => { await (local ? checkoutBranch(backend, path, name) : checkoutRemote(backend, path, name)) })
        break
      case 'newFrom': show({ view: 'new', from: row }); break
      case 'merge': void change(id, () => mergeBranch(backend, path, name)); break
      case 'rebase': void change(id, () => rebaseOnto(backend, path, name)); break
      case 'rename': show({ view: 'rename', branch: local! }); break
      case 'delete': show({ view: 'delete', branch: local!, unmerged: false }); break
    }
  }

  const named = (name: string) => {
    if (ask?.view === 'new') {
      // Where you are is HEAD, also on a branch without a commit yet.
      const from = ask.from && !(ask.from.kind === 'local' && ask.from.b.isCurrent) ? ask.from.b.name : null
      void change('create', () => createBranch(backend, path, name, from, true), true)
    } else if (ask?.view === 'rename') {
      const from = ask.branch.name
      void change('rename', async () => {
        await renameBranch(backend, path, from, name)
        return tr('git.branches.renamedTo', { name })
      }, true)
    }
  }

  const confirmed = () => {
    if (ask?.view === 'delete') {
      const { branch, unmerged } = ask
      void run('delete', async () => {
        try {
          const tree = await removeBranch(backend, path, branch, unmerged, tr)
          return tr(tree ? 'git.branches.deletedWithTree' : 'git.branches.deletedOne', { name: branch.name })
        } catch (e) {
          if (!(e instanceof UnmergedError)) throw e
          setAsk({ ...ask, unmerged: true })
          return false
        }
      }, true)
    } else if (ask?.view === 'clear') {
      const { local, unmerged } = ask
      const going = unmerged ?? clearable(local).go
      void run('clear', async () => {
        needFree(path, tr)
        const done = await clearBranches(backend, path, going, !!unmerged, tr, reason)
        const text = clearedText(done, tr)
        if (done.unmerged.length) {
          setAsk({ ...ask, unmerged: going.filter(b => done.unmerged.includes(b.name)) })
          setSheetError(text)
          return false
        }
        if (done.failed.length) throw new Error(text)
        return text
      }, true)
    } else if (ask?.view === 'tree') {
      const folder = ask.path
      void run('tree', async () => {
        needFreeTree(folder, tr)
        await backend.gitWorktreeRemove(path, folder)
        forgetWorktree(folder)
        return tr('worktrees.end.removed', { name: worktreeName(folder) })
      }, true)
    }
  }

  const goToBase = () => void change('base', async () => {
    const text = await switchAndPull(backend, path, base)
    setBaseDone(true)
    return text
  })

  /* ---------- the page ---------- */

  const searching = !!query.trim()
  const actions = list ? hereActions(list, operation).filter(a => matches(query, say(tr, a.label))) : []
  const groups = list
    ? ([
        ['local', tr('git.branches.local'), list.local.filter(b => matches(query, b.name)).map((b): BranchRow => ({ kind: 'local', b }))],
        ['remote', tr('git.branches.remote'), list.remote.filter(b => matches(query, b.name)).map((b): BranchRow => ({ kind: 'remote', b }))],
      ] as const).filter(([, , rows]) => rows.length)
    : []
  // One worktree is the folder itself: nothing to go to.
  const treeRows = trees.length > 1 ? trees.filter(w => matches(query, `${w.branch ?? ''} ${worktreeName(w.path)}`)) : []
  const going = list ? clearable(list.local).go.length : 0
  const result = said && resultLines(said.text)

  const branchRow = (row: BranchRow) => {
    const isCurrent = row.kind === 'local' && row.b.isCurrent
    const line = branchLine(row, tr)
    return (
      <ListRow
        key={row.b.name}
        title={row.b.name}
        mono
        subtitle={line || undefined}
        subtitleLines={2}
        accessory={isCurrent ? 'check' : 'none'}
        accessibilityLabel={[row.b.name, isCurrent ? tr('git.branches.current') : '', line].filter(Boolean).join(', ')}
        onPress={() => { if (!running.current) show({ view: 'actions', row }) }}
      />
    )
  }

  const body = () => {
    if (!list) {
      if (!readError) return <Status label={tr('git.branches.reading')} tone="busy" />
      return /is not inside a git repository$/.test(readError)
        ? <EmptyState title={tr('git.log.notRepo')} />
        : (
            <Banner
              tone="error"
              title={tr('m.git.couldNotReadBranches')}
              message={reason(readError)}
              action={<Button label={tr('common.actions.retry')} size="sm" loading={refreshing} onPress={() => void refresh()} />}
            />
          )
    }
    return (
      <>
        {readError
          ? <Banner tone="error" title={tr('m.git.couldNotReadBranches')} message={reason(readError)} action={<Button label={tr('common.actions.retry')} size="sm" loading={refreshing} onPress={() => void refresh()} />} />
          : null}
        {base && !baseDone
          ? <Button block label={`${tr('m.git.switchAndPull')} · ${base}`} loading={doing === 'base'} disabled={!!doing || !!operation} onPress={goToBase} />
          : null}
        <SearchField label={tr('git.branches.search')} value={query} onChangeText={setQuery} />
        {actions.length
          ? (
              <ListSection line={false}>
                {actions.map(a => (
                  <ListRow
                    key={a.id}
                    title={say(tr, a.label)}
                    titleLines={2}
                    subtitle={a.why && say(tr, a.why)}
                    subtitleLines={2}
                    detail={a.count && doing !== a.id ? say(tr, a.count) : undefined}
                    trailing={doing === a.id ? <Spinner size={icon.size} /> : undefined}
                    accessory="none"
                    disabled={!!a.why}
                    onPress={() => here(a.id)}
                  />
                ))}
              </ListSection>
            )
          : null}
        {groups.map(([id, title, rows]) => {
          const shut = folded[id] && !searching
          const left = rows.length - shown[id]
          return (
            <ListSection
              key={id}
              title={title}
              aside={<Text variant="caption" tone="subtle" tabular>{rows.length}</Text>}
              folded={shut}
              onToggleFold={searching ? undefined : () => setFolded(f => ({ ...f, [id]: !f[id] }))}
            >
              {rows.slice(0, shown[id]).map(branchRow)}
              {left > 0
                ? <ListRow title={tr('m.tools.showMore', { n: Math.min(left, PAGE) })} titleTone="muted" accessory="none" onPress={() => setShown(n => ({ ...n, [id]: n[id] + PAGE }))} />
                : null}
              {id === 'local' && going && !searching
                ? <ListRow title={tr('git.branches.clearItem')} titleTone="muted" accessory="none" onPress={() => { if (!running.current) show({ view: 'clear', local: list.local, unmerged: null }) }} />
                : null}
            </ListSection>
          )
        })}
        {treeRows.length
          ? (
              <ListSection title={tr('worktrees.title')}>
                {treeRows.map(w => (
                  <ListRow
                    key={w.path}
                    title={w.branch ?? tr('m.git.detached')}
                    mono={!!w.branch}
                    subtitle={w.path === path ? tr('worktrees.inView') : w.isMain ? tr('worktrees.projectFolder') : worktreeName(w.path)}
                    trailing={!w.isMain && w.path !== path
                      ? <IconButton icon={Trash2} label={`${tr('worktrees.end.action')}: ${worktreeName(w.path)}`} edge="end" onPress={() => { if (!running.current) show({ view: 'tree', path: w.path }) }} />
                      : undefined}
                    accessory="none"
                    onPress={w.path === path ? undefined : () => router.push({ pathname: '/project', params: { path: w.path } })}
                  />
                ))}
              </ListSection>
            )
          : null}
        {searching && !actions.length && !groups.length && !treeRows.length
          ? <Text variant="bodySm" tone="subtle" accessibilityLiveRegion="polite">{tr('git.branches.noMatch', { query: query.trim() })}</Text>
          : null}
      </>
    )
  }

  return (
    <View style={s.screen}>
      <ScreenScroll key={stops} refreshing={refreshing} onRefresh={() => void refresh()}>
        <MergeBanner
          path={path}
          version={version}
          onRead={op => setOperation(op?.kind ?? null)}
          onCommit={() => router.push({ pathname: '/changes', params: { path } })}
          onChanged={(text, failed = false) => {
            setSaid(text ? { text, failed } : null)
            void load()
          }}
        />
        {body()}
      </ScreenScroll>
      {result
        ? (
            <View style={[s.dock, { paddingBottom: Math.max(insets.bottom, space[3]) }]}>
              <Banner
                tone={said!.failed ? 'error' : undefined}
                title={result.detail ? result.title : undefined}
                message={result.detail || result.title}
                onDismiss={() => setSaid(null)}
              />
            </View>
          )
        : null}
      <BranchSheet
        ask={ask}
        open={open}
        onClose={() => setOpen(false)}
        current={list?.current ?? null}
        operation={operation}
        doing={doing}
        error={sheetError}
        onAction={act}
        onName={named}
        onConfirm={confirmed}
      />
    </View>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgCanvas },
  /** What an action said stays in sight, wherever the page was scrolled to. */
  dock: { paddingHorizontal: edge.start, paddingTop: space[2] },
}))
