import { useCallback, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { RefreshCw } from 'lucide-react-native'
import type { GhRun } from '~/types/ipc'
import { groupRuns, workflowsOf } from '~/utils/actionRuns'
import { forgeName } from '~/utils/forge'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { makeStyles, space } from '@/theme'
import { backend } from '@/remote'
import { hasMoreRuns, runListKey, useNoForge, useReleases } from '@/state/releases'
import { matches, runLine, runName, runTitle } from '@/chat/releases'
import { runState } from '@/chat/runState'
import { useNow } from '@/chat/time'
import { StateEnd } from '@/screens/EnvActions'
import { startPolling } from '@/screens/livePoll'
import { messageOf } from '@/screens/names'
import { useForgeProvider } from '@/screens/useForge'
import { Banner, Button, EmptyState, IconButton, ListRow, ListSection, SearchField, Segmented, Select, Spinner, Status, Text, height, icon } from '@/ui'

/** The branch the project is on, read when only its runs are wanted: `null` when it is on none. */
type Branch = { name: string | null } | { error: string } | 'reading'

/**
 * A project's recent workflow runs, or pipelines on GitLab (the desktop's `ActionsPanel.vue`): those going on top, all
 * branches' or the current branch's, one workflow's when there are several. A run opens to its jobs (`/release`).
 */
export function ActionsTool({ path }: { path: string }) {
  const s = useStyles()
  const tr = useT()
  const router = useRouter()
  const now = useNow()
  const provider = useForgeProvider(path)
  const noForge = useNoForge(path)
  const [scope, setScope] = useState<'all' | 'branch'>('all')
  const [branch, setBranch] = useState<Branch>('reading')
  const [workflow, setWorkflow] = useState('')
  const [query, setQuery] = useState('')

  const name = scope === 'all' ? null : typeof branch === 'object' && 'name' in branch ? branch.name : null
  /** Which runs to show is known: all of them, or those of a branch that was read. */
  const ready = scope === 'all' || name !== null
  const list = useReleases(st => (ready ? st.runLists[runListKey(path, name)] : undefined))
  const runs = list?.runs ?? null

  const load = useCallback((quiet = false) => useReleases.getState().loadRuns(path, name, { quiet }), [path, name])
  useFocusEffect(useCallback(() => {
    if (ready) return startPolling(() => load(true), 30_000, { immediate: true })
  }, [ready, load]))

  // The newest choice wins: a branch read for an earlier one is dropped.
  const asked = useRef(0)
  const choose = (next: 'all' | 'branch') => {
    const mine = ++asked.current
    setScope(next)
    if (next === 'all') return
    setBranch('reading')
    backend.gitState(path).then(
      (g) => { if (asked.current === mine) setBranch({ name: g.branch }) },
      (e) => { if (asked.current === mine) setBranch({ error: messageOf(e) }) },
    )
  }

  // GitLab's pipelines are of one or two kinds with the same name: nothing to choose between.
  const workflows = useMemo(() => workflowsOf(runs ?? []), [runs])
  const several = new Set(workflows.map(w => w.name)).size > 1
  const only = several && workflows.some(w => String(w.id) === workflow) ? workflow : ''
  const grouped = useMemo(() => groupRuns(runs ?? [], only ? Number(only) : null), [runs, only])
  const hit = (r: GhRun) => matches(query, r.title, r.workflow, r.headBranch, `#${r.number}`, runState(r.state).word)
  const active = grouped.active.filter(hit)
  const done = grouped.done.filter(hit)

  const row = (r: GhRun) => {
    const state = runState(r.state)
    // Titled as on the desktop, by what it is about; its workflow and number stand under it, once.
    const title = runTitle(r, provider)
    const name = runName(r)
    const line = [name === title ? '' : title === r.workflow ? `#${r.number}` : name, runLine({ ...r, title: r.workflow }, now)].filter(Boolean).join(' · ')
    return (
      <ListRow
        key={r.id}
        title={title}
        subtitle={line}
        subtitleLines={2}
        trailing={<StateEnd label={state.word} tone={state.tone} />}
        accessibilityLabel={[title, state.word, line].filter(Boolean).join(', ')}
        onPress={() => router.push({ pathname: '/release', params: { path, key: `run:${r.id}`, from: 'actions' } })}
      />
    )
  }

  // The tool's own name on this forge; the workspace screen only knows "Actions".
  if (noForge) return <EmptyState title={tr('actions.noForge')} />

  const reading = <Status label={tr('links.reading', { forge: forgeName(provider) })} tone="busy" />
  const again = (onPress: () => void) => <Button label={tr('common.actions.retry')} size="sm" onPress={onPress} />
  const body = () => {
    if (scope === 'branch' && branch === 'reading') return reading
    if (scope === 'branch' && typeof branch === 'object' && 'error' in branch) {
      return <Banner tone="error" title={tr('m.builds.branchFailed')} message={branch.error} action={again(() => choose('branch'))} />
    }
    if (!ready) return <Text variant="bodySm" tone="muted">{tr('actions.noBranch')}</Text>
    if (!runs) {
      return list?.error && !(list.loading && !list.quiet)
        ? <Banner tone="error" title={tr('m.builds.runsFailed')} message={sayText(list.error, tr)} action={again(() => void load())} />
        : reading
    }
    return (
      <>
        {list?.error ? <Banner tone="error" message={tr('links.couldNotRefresh', { error: sayText(list.error, tr) })} /> : null}
        {!runs.length
          ? <EmptyState title={name ? tr(`actions.noneBranch.${provider}`, { branch: name }) : tr(`actions.none.${provider}`)} body={tr(`actions.noneHint.${provider}`)} />
          : !active.length && !done.length
            ? <EmptyState title={tr('shell.menu.noMatches')} action={<Button label={tr('m.kit.clearSearch')} onPress={() => setQuery('')} />} />
            : null}
        {active.length ? <ListSection title={tr('actions.running')}>{active.map(row)}</ListSection> : null}
        {done.length ? <ListSection title={active.length ? tr('actions.recent') : undefined}>{done.map(row)}</ListSection> : null}
        {hasMoreRuns(list) && !query.trim()
          ? <Button label={tr('actions.showMore')} variant="ghost" edge="start" loading={!!list?.loading && !list.quiet} onPress={() => void useReleases.getState().moreRuns(path, name)} />
          : null}
      </>
    )
  }

  return (
    <>
      <View style={s.controls}>
        <View style={s.search}>
          <SearchField label={tr('actions.find')} value={query} onChangeText={setQuery} style={s.fill} />
          {list?.loading && !list.quiet
            ? <View style={s.busy}><Spinner size={icon.size} label={tr('links.reading', { forge: forgeName(provider) })} /></View>
            : <IconButton icon={RefreshCw} label={tr('actions.readAgain')} edge="end" disabled={!ready} onPress={() => void load()} />}
        </View>
        <Segmented
          label={tr('actions.scopeLabel')}
          options={[{ value: 'all', label: tr('actions.scope.all') }, { value: 'branch', label: tr('actions.scope.branch') }]}
          value={scope}
          onChange={choose}
        />
        {several
          ? (
              <Select
                label={tr('actions.workflow')}
                labelHidden
                options={[{ value: '', label: tr('actions.allWorkflows') }, ...workflows.map(w => ({ value: String(w.id), label: w.name, aside: String(w.count) }))]}
                value={only}
                onChange={setWorkflow}
              />
            )
          : null}
      </View>
      {body()}
    </>
  )
}

const useStyles = makeStyles(() => ({
  controls: { gap: space[2] },
  search: { flexDirection: 'row', alignItems: 'center' },
  fill: { flex: 1, minWidth: 0 },
  // As wide as the button it stands for.
  busy: { width: height.row, height: height.row, alignItems: 'center', justifyContent: 'center', marginRight: -(height.row - icon.size) / 2 },
}))
