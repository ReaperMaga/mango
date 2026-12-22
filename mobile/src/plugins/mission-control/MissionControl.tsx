import { useStrings } from '@/state/strings'
import { useCallback, useState, useEffect, useRef } from 'react'
import { AppState, Pressable, View } from 'react-native'
import { titleOf } from '~/utils/orchestration'
import type { TeamRun } from '@/remote/teams'
import { useFocusEffect, useRouter } from 'expo-router'
import { ChevronDown, Folder, Radar, SearchX } from 'lucide-react-native'
import type { Thread } from '~/types/chat'
import { useNow } from '@/chat/time'
import { backend } from '@/remote'
import { envOf, syncEnv } from '@/remote/chatSync'
import { groupByProject } from '@/screens/homeGroups'
import { filterChats } from '@/screens/homeSearch'
import { refreshAll } from '@/screens/lifecycle'
import { LIVE_LIST_MS, startPolling } from '@/screens/livePoll'
import { OFFLINE, placeOf, projectName } from '@/screens/names'
import { placesOf } from '@/screens/places'
import { ScreenScroll } from '@/screens/Screen'
import { useEnvs } from '@/state/envs'
import { useNetwork } from '@/state/network'
import { useThreads } from '@/state/threads'
import { makeStyles, space, touch, useTheme } from '@/theme'
import { Badge, Banner, Button, EmptyState, ListRow, ListSection, SearchField, Sheet, Text, haptic, type BadgeTone } from '@/ui'
import { readOnlyChat } from '@/state/threadModel'
import { addCounts, countsLabel, groupChats, outcomeLabels, primary, projectLabels, runCounts, sections, teamChats, teamSection, titles, type Section } from './board'
import type { Orchestration } from '~/types/orchestration'
import { useTeamRuns } from '@/state/teamRuns'
import { useUndo } from '@/state/undo'
import { sharedOutcome } from '~/utils/sharedRuns'
import { useBoard } from './settings'
import { BoardTools } from './Tools'
import { groupName, topics, weight, sharedFiles } from './organizer'
import { SlidersHorizontal } from 'lucide-react-native'
import { IconButton } from '@/ui'
import { ChatRow } from './ChatRow'
import { reviewOrder } from './review'
import { ReviewSheet } from './ReviewSheet'

type Filter = typeof primary[number]
const tones = { waiting: 'waiting', finished: 'done', running: 'running', error: 'error' } as const
const badges: Record<Section, BadgeTone> = { ...tones, recent: 'neutral', idle: 'neutral', settled: 'neutral' }

// Poll running instances even before their first chat appears. Each pass reads revisions first.
// A place that cannot be read keeps its last known runs, so their chats stay on the orchestrator.
async function syncBoard() {
  const { envs, instances } = useEnvs.getState()
  const runs = await Promise.all(placesOf(envs, instances).map(async ({ env, instance }) => {
    const at = { hostId: env.id, instance }
    const [, teams] = await Promise.all([syncEnv(at).catch(() => {}), backend.teamRuns(at).catch(() => null)])
    return { teams, prefix: `env://${env.id}/${instance}/` }
  }))
  const fresh = runs.flatMap(r => r.teams ?? [])
  useTeamRuns.getState().save(fresh)
  const cached = Object.values(useTeamRuns.getState().runs)
  const kept = runs.filter(r => !r.teams).flatMap(r => cached.filter(t => t.run.projectPath.startsWith(r.prefix)))
  return { teams: [...fresh, ...kept], incomplete: runs.some(r => !r.teams) }
}

export function MissionControl() {
  const tr = useStrings()
  const router = useRouter()
  const [board, setBoard] = useState<{ teams: TeamRun[]; incomplete: boolean }>(() => ({ teams: Object.values(useTeamRuns.getState().runs), incomplete: false }))
  const load = useCallback(async () => setBoard(await syncBoard()), [])
  const s = useStyles()
  const t = useTheme()
  const now = useNow()
  const threads = useThreads(st => st.threads)
  const elsewhere = useThreads(st => st.elsewhere)
  const envs = useEnvs(st => st.envs)
  const status = useEnvs(st => st.status)
  const offline = useNetwork(st => st.online === false)
  const [tools, showTools] = useState(false)
  const [focus, setFocus] = useState(false)
  const [tag, setTag] = useState('')
  const { group, marks, visited, mark, settledRuns, settleRun } = useBoard()
  const previous = useRef(threads)
  useEffect(() => {
    for (const c of Object.values(threads)) {
      if (marks[c.id]?.autoPin && c.status === 'error' && previous.current[c.id]?.status !== 'error') mark(c.id, { pin: true })
    }
    previous.current = threads
  }, [threads, marks])
  useEffect(() => () => { useBoard.setState({ visited: Date.now() }) }, [])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter | null>(null)
  const [project, setProject] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [folds, setFolds] = useState<Partial<Record<Section | 'orchestrators' | 'settledRuns', boolean>>>({ idle: true, settled: true, settledRuns: true })
  const [review, setReview] = useState<{ chat: Thread; pending: string[] } | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  useFocusEffect(useCallback(() => startPolling(load, LIVE_LIST_MS, {
    immediate: true,
    canRun: () => AppState.currentState === 'active' && useNetwork.getState().online !== false,
  }), []))

  const hosts = new Map(envs.map(env => [env.id, env]))
  const host = (path: string) => hosts.get(envOf(path)?.hostId ?? '')
  const place = (path: string) => placeOf(path, host(path) ?? null)
  const settled = new Set(settledRuns)
  const runsHere = board.teams.filter(({ run }) => host(run.projectPath) && !run.archived && run.status !== 'draft')
  const members = teamChats(runsHere.map(t => t.run), threads)
  const chats = Object.values(threads).filter(c => !c.archived && host(c.projectPath) && !members.has(c.id)
    && (!c.parentId || (elsewhere[c.id]?.status ?? c.status) === 'waiting'))
  const available = runsHere.flatMap(({ run }) => {
    const section = !settled.has(run.id) && teamSection(run)
    return section ? [{ run, section, counts: runCounts(run, threads, elsewhere) }] : []
  })
  const settledTeams = runsHere.filter(({ run }) => settled.has(run.id))
  const projects = groupByProject(chats).map(({ path, name, chats }) => ({ path, name, chats }))
  const known = new Set(projects.map(p => p.path))
  for (const { run: { projectPath: path } } of available) {
    if (known.has(path)) continue
    known.add(path)
    projects.push({ path, name: projectName(path), chats: [] })
  }
  const labels = projectLabels(projects, place)
  const scoped = filterChats(project ? chats.filter(c => c.projectPath === project) : chats, query)
  const matches = scoped.filter(c => !tag || topics(c, marks[c.id]).includes(tag))
  const groups = groupChats(matches, elsewhere)
  const shared = sharedFiles([...groups.running, ...groups.waiting])
  const pinned = groups.idle.filter(c => marks[c.id]?.pin || (marks[c.id]?.until ?? Infinity) <= now)
  groups.recent.push(...pinned)
  groups.idle = groups.idle.filter(c => !pinned.includes(c))
  const rank = (a: Thread, b: Thread) => weight(marks[b.id]) - weight(marks[a.id])
  for (const key of sections) if (key !== 'running') groups[key].sort(rank)
  const since = primary.map(key => ({ key, count: groups[key].filter(c => c.updatedAt > visited).length })).filter(v => v.count)
  const visibleSince = visited && now - visited > 60000 && since.length
  const startReview = (chat: Thread) => setReview({ chat, pending: reviewOrder(groups.finished.filter(c => !readOnlyChat(c)), chat.id).slice(1) })
  const finished = new Map(groups.finished.map(c => [c.id, c]))
  const pending = review?.pending.filter(id => finished.has(id)) ?? []
  const next = () => {
    const chat = pending.length ? finished.get(pending[0]!) : null
    setReview(chat ? { chat, pending: pending.slice(1) } : null)
  }
  const visible = sections.filter(key => (!filter || filter === key) && (!focus || primary.some(k => k === key)) && groups[key].length)
  const blocks = new Map<string, { title: string; key: Section; chats: Thread[] }>()
  for (const key of visible) for (const chat of groups[key]) {
    const title = group === 'Status' ? tr(titles[key]) : group === 'Project' ? labels.get(chat.projectPath)! + ' · ' + place(chat.projectPath) : groupName(chat, group)
    const id = group === 'Project' ? chat.projectPath : title
    const block = blocks.get(id) ?? { title, key, chats: [] }
    block.chats.push(chat)
    blocks.set(id, block)
  }
  const search = query.trim().toLowerCase()
  const matchingTeams = available.filter(({ run }) => !tag && (!project || project === run.projectPath) &&
    [titleOf(run), projectName(run.projectPath), ...run.phases.flatMap(p => [p.title, p.delivery?.branch,
      p.issue && '#' + p.issue.number, p.delivery?.pull && '#' + p.delivery.pull.number])]
      .some(value => value?.toLowerCase().includes(search)))
  const teams = matchingTeams.filter(({ section, counts }) => filter ? section === filter || counts[filter] > 0
    : !focus || section !== 'idle' || primary.some(key => counts[key] > 0))
  const teamCount = (key: Filter) => matchingTeams.reduce((n, t) => n + t.counts[key], 0)
  const settle = (run: Orchestration) => {
    haptic('select')
    settleRun(run.id, true)
    useUndo.getState().offer(tr('Orchestrator settled'), () => settleRun(run.id, false))
  }
  const teamsFolded = !filter && !query.trim() && !!folds.orchestrators
  const settledFolded = !!folds.settledRuns
  const stale = envs.filter(e => ['error', 'reconnecting'].includes(status[e.id]?.state ?? ''))
  const clear = () => { setProject(null); setFilter(null); setQuery(''); setTag(''); setFocus(false) }
  const pick = (path: string | null) => { setProject(path); setPicking(false) }

  return (
    <ScreenScroll style={s.screen} refreshing={refreshing} onRefresh={async () => {
      setRefreshing(true)
      try { await refreshAll(); await load() } finally { setRefreshing(false) }
    }}>
      {offline ? <Banner title={OFFLINE.title} message={OFFLINE.message} />
        : stale.length ? <Banner message={`Showing saved chats for ${stale.map(e => e.name).join(', ')}. Pull down to retry.`} /> : null}
      <View style={s.controls}>
        <View style={s.line}>
          <Pressable onPress={() => setPicking(true)} accessibilityRole="button" accessibilityHint="Filter by project"
            style={({ pressed }) => [s.picker, pressed && s.active]}>
            <Folder size={17} color={t.colors.fgSubtle} />
            <Text variant="label" numberOfLines={2} style={s.project}>{project ? `${labels.get(project) ?? projectName(project)} · ${place(project)}` : tr('All projects')}</Text>
            <ChevronDown size={16} color={t.colors.fgSubtle} />
          </Pressable>
          <Button size="sm" variant={focus ? 'primary' : 'ghost'} label={tr('Focus')} onPress={() => setFocus(!focus)} />
          <IconButton icon={SlidersHorizontal} label={tr('Board settings')} onPress={() => showTools(true)} />
          {!backend.real ? <Badge label={tr('Simulated')} style={s.simulated} dashed /> : null}
        </View>
        {tools ? <BoardTools current={{ group, project, query, filter, focus, tag }} apply={view => {
          useBoard.setState({ group: view.group })
          setProject(view.project)
          setQuery(view.query)
          setFilter(view.filter)
          setFocus(view.focus)
          setTag(view.tag)
        }} chats={scoped} tag={tag} select={setTag} close={() => showTools(false)} /> : null}
        {tag ? <Button label={tr('Clear tag') + ' · ' + tag} onPress={() => setTag('')} /> : null}
        {visibleSince ? <ListSection title={tr('Since your last visit')}>
          {since.map(({ key, count }) => <ListRow key={key} title={tr(titles[key])} detail={String(count)} onPress={() => setFilter(key)} />)}
        </ListSection> : null}
        <SearchField value={query} onChangeText={setQuery} label={tr('Search chats')} />
        <View style={s.filters}>
          {primary.map(key => {
            const total = groups[key].length + teamCount(key)
            const selected = filter === key
            return (
              <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected }}
                accessibilityLabel={`${tr(titles[key])}, ${total}`}
                onPress={() => { haptic('select'); setFilter(selected ? null : key) }}
                style={({ pressed }) => [s.filter, (pressed || selected) && s.active, selected && s.selected]}>
                <Text variant="headline" tone={total ? tones[key] : 'subtle'} tabular>{total}</Text>
                <Text variant="caption" tone={selected ? 'fg' : 'subtle'} style={s.center}>{tr(titles[key])}</Text>
              </Pressable>
            )
          })}
        </View>
      </View>
      {board.incomplete && !offline && !stale.length ? <Banner message={tr('Some teams could not be loaded.')} /> : null}
      {teams.length ? <ListSection title={tr('Orchestrators')} folded={teamsFolded}
        onToggleFold={filter || query.trim() ? undefined : () => setFolds({ ...folds, orchestrators: !teamsFolded })}
        aside={<>
          {teamsFolded ? <Text variant="caption" tone="subtle" numberOfLines={1} style={s.counts}>{countsLabel(addCounts(teams.map(t => t.counts)), tr)}</Text> : null}
          <Badge tone="neutral" label={String(teams.length)} />
        </>}>
        {teamsFolded ? null : teams.map(({ run, counts }) => {
          const path = run.projectPath
          const phase = run.phases.find(p => p.status !== 'done' && !p.skipped) ?? run.phases.at(-1)
          const delivery = phase?.delivery
          const refs = [phase?.issue && '#' + phase.issue.number, delivery?.pull && 'PR #' + delivery.pull.number,
            delivery?.branch].filter(Boolean).join(' · ')
          const questions = run.decisions?.filter(d => d.status === 'pending') ?? []
          const result = sharedOutcome(run).result
          const done = run.phases.filter(p => p.status === 'done' || p.skipped).length
          const size = run.personas.length || Object.keys(run.chats).length
          return <ListRow key={path + run.id} title={titleOf(run)}
            subtitle={[
              countsLabel(counts, tr),
              [labels.get(path) ?? projectName(path), place(path)].join(' · '),
              [size + ' ' + tr(size === 1 ? 'member' : 'members'), run.phases.length ? done + '/' + run.phases.length + ' ' + tr('Phases complete') : '', refs].filter(Boolean).join(' · '),
              run.note || phase?.title,
            ].filter(Boolean).join('\n')}
            subtitleLines={4} subtitleTone={result === 'failed' ? 'error' : result === 'incomplete' ? 'waiting' : 'subtle'}
            detail={questions.length ? tr('Needs you') + ' · ' + questions.length : tr(outcomeLabels[result])}
            accessibilityHint={tr('Long press to settle')}
            onLongPress={() => settle(run)}
            onPress={() => router.push({ pathname: '/team', params: { path, id: run.id } })} />
        })}
      </ListSection> : null}
      {Array.from(blocks, ([id, { key, title, chats: list }]) => {
        const fixed = group !== 'Status' || !!filter || !!query.trim()
        const folded = !fixed && !!folds[key]
        return (
          <ListSection key={id} title={title} folded={folded}
            onToggleFold={fixed ? undefined : () => setFolds({ ...folds, [key]: !folded })}
            aside={<Badge tone={group === 'Status' ? badges[key] : 'neutral'} label={String(list.length)} />}>
            {folded ? null : list.map((chat, i) => (
              <ChatRow key={chat.id} chat={chat} project={labels.get(chat.projectPath)!} place={place(chat.projectPath)} now={now} shared={shared.get(chat.id)} section={group === 'Status' ? key : visible.find(k => groups[k].includes(chat))!} first={i === 0}
                onReview={groups.finished.includes(chat) && !readOnlyChat(chat) ? startReview : undefined} />
            ))}
          </ListSection>
        )
      })}
      {!visible.length && !teams.length ? (project || tag || focus || filter || query.trim()
        ? <EmptyState icon={SearchX} title={tr('No chats match')} action={<Button label={tr('Clear filters')} onPress={clear} />} />
        : <EmptyState icon={Radar} title={tr('No chats yet')} body="Start a chat from Home or pull down to refresh your environments." />) : null}
      {settledTeams.length && !filter && !focus && !query.trim() ? <ListSection title={tr('Settled orchestrators')} folded={settledFolded}
        onToggleFold={() => setFolds({ ...folds, settledRuns: !settledFolded })}
        aside={<Badge tone="neutral" label={String(settledTeams.length)} />}>
        {settledFolded ? null : settledTeams.map(({ run }) => <ListRow key={run.id} title={titleOf(run)}
          subtitle={[labels.get(run.projectPath) ?? projectName(run.projectPath), place(run.projectPath)].join(' · ')}
          detail={tr('Restore')} onPress={() => { haptic('select'); settleRun(run.id, false) }} />)}
      </ListSection> : null}
      {review ? (
        <ReviewSheet chat={review.chat} remaining={pending.length} onNext={next} onClose={() => setReview(null)}
          project={labels.get(review.chat.projectPath) ?? projectName(review.chat.projectPath)} place={place(review.chat.projectPath)}
          offline={offline || stale.some(e => e.id === host(review.chat.projectPath)?.id)} />
      ) : null}
      <Sheet title={tr('Project')} visible={picking} onClose={() => setPicking(false)}>
        <ListSection>
          <ListRow title={tr('All projects')} accessory={project === null ? 'check' : 'none'} onPress={() => pick(null)} />
          {projects.map(({ path, chats }) => (
            <ListRow key={path} title={labels.get(path)!} subtitle={place(path)} detail={String(chats.length + available.filter(t => t.run.projectPath === path).length)}
              accessory={project === path ? 'check' : 'none'} onPress={() => pick(path)} />
          ))}
        </ListSection>
      </Sheet>
    </ScreenScroll>
  )
}

const useStyles = makeStyles(t => ({
  screen: { gap: space[4], paddingTop: 0 },
  controls: { gap: space[2] },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  picker: { minHeight: touch.min, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], borderRadius: t.radius.sm },
  simulated: { alignSelf: 'center' },
  project: { flexShrink: 1 },
  filters: { flexDirection: 'row', gap: space[1] },
  filter: { flex: 1, alignItems: 'center', paddingVertical: space[2], borderWidth: 1, borderColor: 'transparent', borderRadius: t.radius.md },
  center: { textAlign: 'center' },
  counts: { flexShrink: 1 },
  active: { backgroundColor: t.colors.bgActive },
  selected: { borderColor: t.colors.lineStrong },
}))
