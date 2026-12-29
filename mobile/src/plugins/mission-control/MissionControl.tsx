import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { ClipboardPaste, QrCode } from 'lucide-react-native'
import type { Thread } from '~/types/chat'
import { useNow } from '@/chat/time'
import { useT, type Key } from '@/i18n'
import { backend } from '@/remote'
import { envOf, syncEnv } from '@/remote/chatSync'
import type { TeamRun } from '@/remote/teams'
import { runTitle } from '@/screens/ProjectTree'
import { isSlices, type AnyRun } from '@/screens/projectRows'
import { groupByProject } from '@/screens/homeGroups'
import { filterChats } from '@/screens/homeSearch'
import { refreshAll } from '@/screens/lifecycle'
import { LIVE_LIST_MS, startPolling } from '@/screens/livePoll'
import { OFFLINE, placeOf, projectName } from '@/screens/names'
import { placesOf } from '@/screens/places'
import { ScreenScroll } from '@/screens/Screen'
import { useEnvs } from '@/state/envs'
import { useNetwork } from '@/state/network'
import { useSliceRuns } from '@/state/sliceRuns'
import { useTeamRuns } from '@/state/teamRuns'
import { readRuns } from '@/slices/sync'
import { readOnlyChat } from '@/state/threadModel'
import { useThreads } from '@/state/threads'
import { useUndo } from '@/state/undo'
import { makeStyles, space } from '@/theme'
import { Badge, Banner, Button, EmptyState, ListRow, ListSection, RipenessDot, Sheet, Status, Text, haptic, type DotStatus } from '@/ui'
import { addCounts, countsText, groupChats, primary, projectLabels, runCounts, sectionKeys, sections, teamChats, teamSection, type Section } from './board'
import { BoardHead, type Filter } from './BoardHead'
import { ChatRow } from './ChatRow'
import { groupKey, NO_RUN, sharedFiles, tagKey, tagText, topics, weight, type Group } from './organizer'
import { reviewOrder } from './review'
import { ReviewSheet } from './ReviewSheet'
import { RunRow } from './RunRow'
import { useBoard } from './settings'
import { BoardTools } from './Tools'

/** What an empty tab says. */
const NONE: Record<Filter, Key> = { waiting: 'm.mission.noneWaiting', finished: 'm.mission.noneFinished', running: 'm.mission.noneRunning', error: 'm.mission.noneFailed' }
const DOTS: Record<Filter, DotStatus> = { waiting: 'waiting', finished: 'working', running: 'running', error: 'error' }

// Poll running instances even before their first chat appears. Each pass reads revisions first.
// A place that cannot be read keeps its last known runs, so their chats stay on the orchestrator.
async function syncBoard() {
  const { envs, instances } = useEnvs.getState()
  const runs = await Promise.all(placesOf(envs, instances).map(async ({ env, instance }) => {
    const at = { hostId: env.id, instance }
    const [, teams] = await Promise.all([syncEnv(at).catch(() => {}), readRuns(at).then(all => all.teams, () => null)])
    return { teams, prefix: `env://${env.id}/${instance}/` }
  }))
  const fresh = runs.flatMap(r => r.teams ?? [])
  const cached = Object.values(useTeamRuns.getState().runs)
  const kept = runs.filter(r => !r.teams).flatMap(r => cached.filter(t => t.run.projectPath.startsWith(r.prefix)))
  return { teams: [...fresh, ...kept], incomplete: runs.some(r => !r.teams) }
}

/**
 * Every chat and run of the connected environments by what they need: waiting ones first, answered in place, then the
 * finished ones to go through, what runs and what failed. Laid out as Home is; the counts are its tabs.
 */
export function MissionControl() {
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const now = useNow()
  const [board, setBoard] = useState<{ teams: TeamRun[]; incomplete: boolean }>(() => ({ teams: Object.values(useTeamRuns.getState().runs), incomplete: false }))
  /** The environments were asked at least once: only then does an empty board mean that there is nothing. */
  const [read, setRead] = useState(false)
  /** A pass that asked fewer places can end after a newer one: only the newest counts. */
  const pass = useRef(0)
  const load = useCallback(async () => {
    const mine = ++pass.current
    const next = await syncBoard()
    if (mine !== pass.current) return
    setBoard(next)
    setRead(true)
  }, [])
  const slices = useSliceRuns(st => st.runs)
  const threads = useThreads(st => st.threads)
  const elsewhere = useThreads(st => st.elsewhere)
  const chatsLoaded = useThreads(st => st.loaded)
  const envs = useEnvs(st => st.envs)
  const envsLoaded = useEnvs(st => st.loaded)
  const instances = useEnvs(st => st.instances)
  const status = useEnvs(st => st.status)
  const offline = useNetwork(st => st.online === false)
  const { group, marks, visited, mark, settledRuns, settleRun } = useBoard()

  const [focus, setFocus] = useState(false)
  const [tag, setTag] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter | null>(null)
  const [project, setProject] = useState<string | null>(null)
  const [folds, setFolds] = useState<Partial<Record<Section | 'orchestrators' | 'settledRuns', boolean>>>({ idle: true, settled: true, settledRuns: true })
  const [tools, showTools] = useState(false)
  const [sinceOpen, setSinceOpen] = useState(false)
  const [review, setReview] = useState<{ chat: Thread; pending: string[] } | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const previous = useRef(threads)
  useEffect(() => {
    for (const c of Object.values(threads)) {
      if (marks[c.id]?.autoPin && c.status === 'error' && previous.current[c.id]?.status !== 'error') mark(c.id, { pin: true })
    }
    previous.current = threads
  }, [threads, marks])
  useEffect(() => () => { useBoard.setState({ visited: Date.now() }) }, [])
  // Opened before the instances are known, the first pass asks nobody: look again as soon as there are places, not one wait later.
  const reachable = placesOf(envs, instances).map(p => `${p.env.id}/${p.instance}`).join('\n')
  useFocusEffect(useCallback(() => startPolling(load, LIVE_LIST_MS, {
    immediate: true,
    canRun: () => AppState.currentState === 'active' && useNetwork.getState().online !== false,
  }), [load, reachable]))

  const searching = !!query.trim()
  const hosts = new Map(envs.map(env => [env.id, env]))
  const host = (path: string) => hosts.get(envOf(path)?.hostId ?? '')
  const place = (path: string) => placeOf(path, host(path) ?? null)
  const settled = new Set(settledRuns)
  const known = [...board.teams, ...Object.values(slices)]
  const runsHere = known.filter(({ run }) => host(run.projectPath) && !run.archived && run.status !== 'draft')
  // A run of slices keeps its chats to itself also once it is put away.
  const members = teamChats([...runsHere, ...Object.values(slices)].map(t => t.run), threads)
  const chats = Object.values(threads).filter(c => !c.archived && host(c.projectPath) && !members.has(c.id)
    && (!c.parentId || (elsewhere[c.id]?.status ?? c.status) === 'waiting'))
  const available = runsHere.flatMap(({ run }) => {
    const section = !settled.has(run.id) && teamSection(run)
    return section ? [{ run, section, counts: runCounts(run, threads, elsewhere) }] : []
  })
  const settledTeams = runsHere.filter(({ run }) => settled.has(run.id))
  const projects = groupByProject(chats).map(({ path, name, chats }) => ({ path, name, chats }))
  const listed = new Set(projects.map(p => p.path))
  for (const { run: { projectPath: path } } of available) {
    if (listed.has(path)) continue
    listed.add(path)
    projects.push({ path, name: projectName(path), chats: [] })
  }
  const labels = projectLabels(projects, place)
  const labelOf = (path: string) => labels.get(path) ?? projectName(path)
  /** Where it runs is worth a word only when that differs. */
  const places = new Set(projects.map(p => place(p.path)))
  const rowPlace = (path: string) => (places.size > 1 && !project ? place(path) : '')
  const rowProject = (path: string) => (project ? '' : labelOf(path))

  const scoped = filterChats(project ? chats.filter(c => c.projectPath === project) : chats, query)
  const chosen = tag ? tagKey(tag) : ''
  const matches = scoped.filter(c => !chosen || topics(c, marks[c.id]).includes(chosen))
  const groups = groupChats(matches, elsewhere)
  const shared = sharedFiles([...groups.running, ...groups.waiting])
  const pinned = groups.idle.filter(c => marks[c.id]?.pin || (marks[c.id]?.until ?? Infinity) <= now)
  groups.recent.push(...pinned)
  groups.idle = groups.idle.filter(c => !pinned.includes(c))
  const rank = (a: Thread, b: Thread) => weight(marks[b.id]) - weight(marks[a.id])
  for (const key of sections) if (key !== 'running') groups[key].sort(rank)

  const since = primary.map(key => ({ key, count: groups[key].filter(c => c.updatedAt > visited).length })).filter(v => v.count)
  const visibleSince = !!visited && now - visited > 60000 && since.length > 0 && !filter && !searching
  const startReview = (chat: Thread) => setReview({ chat, pending: reviewOrder(groups.finished.filter(c => !readOnlyChat(c)), chat.id).slice(1) })
  const finished = new Map(groups.finished.map(c => [c.id, c]))
  const pending = review?.pending.filter(id => finished.has(id)) ?? []
  const next = () => {
    const chat = pending.length ? finished.get(pending[0]!) : null
    setReview(chat ? { chat, pending: pending.slice(1) } : null)
  }

  const visible = sections.filter(key => (!filter || filter === key) && (!focus || primary.some(k => k === key)) && groups[key].length)
  /** What a group other than by status is called, from what it is gathered by. */
  const nameOf = (key: string, by: Group) => {
    if (by === 'Project') return [labelOf(key), places.size > 1 ? place(key) : ''].filter(Boolean).join(' · ')
    if (by === 'Status') return tr('m.mission.allChats')
    if (by !== 'Team') return key
    const run = known.find(x => x.run.id === key)?.run
    return run ? runTitle(run, tr) : tr(key === NO_RUN ? 'm.mission.independent' : 'orchestrator.name')
  }
  const blocks = new Map<string, { title: string; key: Section; chats: Thread[] }>()
  for (const key of visible) for (const chat of groups[key]) {
    const id = group === 'Status' ? key : group === 'Project' ? chat.projectPath : groupKey(chat, group)
    const block = blocks.get(id) ?? { title: group === 'Status' ? tr(sectionKeys[key]) : nameOf(id, group), key, chats: [] }
    block.chats.push(chat)
    blocks.set(id, block)
  }

  const search = query.trim().toLowerCase()
  const matchingTeams = available.filter(({ run }) => !tag && (!project || project === run.projectPath) &&
    [runTitle(run, tr), projectName(run.projectPath), ...(isSlices(run) ? run.slices.map(s => s.title) : run.phases.flatMap(p => [p.title, p.delivery?.branch,
      p.issue && '#' + p.issue.number, p.delivery?.pull && '#' + p.delivery.pull.number]))]
      .some(value => value?.toLowerCase().includes(search)))
  const teams = matchingTeams.filter(({ section, counts }) => filter ? section === filter || counts[filter] > 0
    : !focus || section !== 'idle' || primary.some(key => counts[key] > 0))
  // A run counts for what its team holds, and at least once where it is listed for its own state.
  const counts = Object.fromEntries(primary.map(key =>
    [key, groups[key].length + matchingTeams.reduce((n, t) => n + Math.max(t.counts[key], t.section === key ? 1 : 0), 0)])) as Record<Filter, number>
  const settle = (run: AnyRun, on: boolean) => {
    haptic('select')
    settleRun(run.id, on)
    if (on) useUndo.getState().offer(tr('m.mission.runSettled'), () => settleRun(run.id, false))
  }
  const openRun = (run: AnyRun) => router.push({ pathname: '/team', params: { path: run.projectPath, id: run.id } })

  const foldable = !filter && !searching
  const teamsFolded = foldable && !!folds.orchestrators
  const settledFolded = !!folds.settledRuns
  const stale = envs.filter(e => ['error', 'reconnecting'].includes(status[e.id]?.state ?? ''))
  const clear = () => { setProject(null); setFilter(null); setQuery(''); setTag(''); setFocus(false) }
  const refresh = async () => {
    setRefreshing(true)
    try { await refreshAll(); await load() } finally { setRefreshing(false) }
  }

  if (!envsLoaded || !chatsLoaded) return <View style={s.center}><Status label={tr('shell.sidebar.loading')} tone="busy" /></View>

  if (!envs.length) {
    return (
      <ScreenScroll>
        <EmptyState
          title={tr('m.home.joinTitle')}
          body={tr('m.home.joinHint')}
          action={(
            <View style={s.ways}>
              <Button label={tr('m.home.scan')} variant="primary" icon={QrCode} block onPress={() => router.push({ pathname: '/join', params: { scan: '1' } })} />
              <Button label={tr('m.home.paste')} icon={ClipboardPaste} block onPress={() => router.push('/join')} />
            </View>
          )}
        />
      </ScreenScroll>
    )
  }

  /** Nothing to list: why, and the way on. */
  const none = () => {
    if (project || tag || focus || searching) return <EmptyState title={tr('m.home.noMatch')} action={<Button label={tr('git.log.clearFilters')} onPress={clear} />} />
    // The banner over the board says why nothing can be known.
    if (offline || (!filter && settledTeams.length)) return null
    if (!read) return <View style={s.wait}><Status label={tr('shell.sidebar.loading')} tone="busy" /></View>
    if (stale.length || board.incomplete) {
      return <EmptyState title={tr('m.home.unread')} body={tr('m.tools.noAnswer')} action={<Button label={tr('common.actions.retry')} loading={refreshing} onPress={() => void refresh()} />} />
    }
    if (filter) return <EmptyState title={tr(NONE[filter])} />
    if (!placesOf(envs, instances).length) return <EmptyState title={tr('m.tools.nowhere')} body={tr('m.tools.nothingRuns')} />
    return <EmptyState title={tr('m.home.empty')} body={tr('m.mission.emptyHint')} />
  }
  const empty = !visible.length && !teams.length
  /** Something of an earlier visit is here to show; without it the empty board says why itself. */
  const saved = chats.length > 0 || runsHere.length > 0
  const count = (n: number) => <Badge label={String(n)} />

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={() => void refresh()}>
      {offline ? <Banner title={OFFLINE.title} message={OFFLINE.message} />
        : stale.length && saved ? <Banner message={tr('m.mission.savedOnly', { names: stale.map(e => e.name).join(', ') })} /> : null}

      <BoardHead
        projects={projects.map(({ path, chats }) => ({ path, label: labelOf(path), place: place(path), count: chats.length + available.filter(t => t.run.projectPath === path).length }))}
        project={project}
        onProject={setProject}
        query={query}
        onQuery={setQuery}
        filter={filter}
        counts={counts}
        onFilter={setFilter}
        narrowed={[focus ? tr('m.mission.focus') : '', tagText(chosen, tr)].filter(Boolean)}
        onWiden={() => { setFocus(false); setTag('') }}
        simulated={!backend.real}
        onSettings={() => showTools(true)}
      />

      {board.incomplete && saved && !offline && !stale.length ? <Banner message={tr('m.mission.runsUnread')} /> : null}

      {visibleSince
        ? (
            <ListSection>
              <ListRow
                title={tr('m.mission.sinceVisit')}
                subtitle={since.map(({ key, count }) => `${tr(sectionKeys[key])} ${count}`).join(' · ')}
                onPress={() => { haptic('select'); if (since.length === 1) setFilter(since[0]!.key); else setSinceOpen(true) }}
              />
            </ListSection>
          )
        : null}

      {teams.length
        ? (
            <ListSection
              title={tr('m.mission.runs')}
              folded={teamsFolded}
              onToggleFold={foldable ? () => setFolds({ ...folds, orchestrators: !teamsFolded }) : undefined}
              aside={(
                <>
                  {teamsFolded ? <Text variant="caption" tone="subtle" numberOfLines={1} style={s.held}>{countsText(addCounts(teams.map(t => t.counts)), tr)}</Text> : null}
                  {count(teams.length)}
                </>
              )}
            >
              {teams.map(({ run, counts }) => (
                <RunRow key={run.projectPath + run.id} run={run} counts={counts} filter={filter} now={now} project={rowProject(run.projectPath)} place={rowPlace(run.projectPath)} onOpen={openRun} onSettle={settle} />
              ))}
            </ListSection>
          )
        : null}

      {Array.from(blocks, ([id, { key, title, chats: list }]) => {
        const fixed = group !== 'Status' || !foldable
        const folded = !fixed && !!folds[key]
        return (
          <ListSection
            key={id}
            title={title}
            tint={group === 'Status' && key === 'waiting'}
            folded={folded}
            onToggleFold={fixed ? undefined : () => setFolds({ ...folds, [key]: !folded })}
            aside={count(list.length)}
          >
            {list.map(chat => (
              <ChatRow
                key={chat.id}
                chat={chat}
                project={group === 'Project' ? '' : rowProject(chat.projectPath)}
                place={group === 'Project' ? '' : rowPlace(chat.projectPath)}
                now={now}
                shared={shared.get(chat.id)}
                section={group === 'Status' ? key : visible.find(k => groups[k].includes(chat))!}
                onReview={finished.has(chat.id) && !readOnlyChat(chat) ? startReview : undefined}
              />
            ))}
          </ListSection>
        )
      })}

      {empty ? none() : null}

      {settledTeams.length && !filter && !focus && !searching
        ? (
            <ListSection
              title={tr('m.mission.settledRuns')}
              folded={settledFolded}
              onToggleFold={() => setFolds({ ...folds, settledRuns: !settledFolded })}
              aside={count(settledTeams.length)}
            >
              {settledTeams.map(({ run }) => (
                <RunRow key={run.id} settled run={run} counts={runCounts(run, threads, elsewhere)} filter={null} now={now} project={labelOf(run.projectPath)} place={places.size > 1 ? place(run.projectPath) : ''} onOpen={openRun} onSettle={settle} />
              ))}
            </ListSection>
          )
        : null}

      {tools
        ? (
            <BoardTools
              chats={scoped}
              current={{ group, project, query, filter, focus, tag }}
              nameOf={nameOf}
              onChange={(change) => {
                if (change.focus !== undefined) setFocus(change.focus)
                if (change.tag !== undefined) setTag(change.tag)
              }}
              apply={(view) => {
                useBoard.setState({ group: view.group })
                setProject(view.project)
                setQuery(view.query)
                setFilter(view.filter)
                setFocus(view.focus)
                setTag(view.tag)
              }}
              onClose={() => showTools(false)}
            />
          )
        : null}
      {review
        ? (
            <ReviewSheet
              chat={review.chat}
              remaining={pending.length}
              onNext={next}
              onClose={() => setReview(null)}
              project={labelOf(review.chat.projectPath)}
              place={place(review.chat.projectPath)}
              offline={offline || stale.some(e => e.id === host(review.chat.projectPath)?.id)}
            />
          )
        : null}
      <Sheet visible={sinceOpen} onClose={() => setSinceOpen(false)} title={tr('m.mission.sinceVisit')}>
        <ListSection>
          {since.map(({ key, count }) => (
            <ListRow
              key={key}
              title={tr(sectionKeys[key])}
              detail={String(count)}
              leading={<RipenessDot status={DOTS[key]} />}
              accessory="none"
              onPress={() => { setSinceOpen(false); setFilter(key) }}
            />
          ))}
        </ListSection>
      </Sheet>
    </ScreenScroll>
  )
}

const useStyles = makeStyles(t => ({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.bgCanvas },
  wait: { alignItems: 'center', paddingVertical: space[8] },
  ways: { alignSelf: 'stretch', width: 280, gap: space[2] },
  held: { flexShrink: 1 },
}))
