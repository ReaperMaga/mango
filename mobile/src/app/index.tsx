import { useCallback, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { Stack, useFocusEffect, useRouter } from 'expo-router'
import Constants from 'expo-constants'
import { ClipboardPaste, Plus, QrCode, Radar, Server, Settings, SquarePen } from 'lucide-react-native'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { makeStyles, space } from '@/theme'
import { Badge, Banner, Button, ButtonRow, EmptyState, IconButton, ListSection, MangoMark, SearchField, Status } from '@/ui'
import { useNow } from '@/chat'
import { backend } from '@/remote'
import { envOf, useFirstRead } from '@/remote/chatSync'
import type { TeamRun } from '@/remote/teams'
import { useEnvs } from '@/state/envs'
import { useNetwork } from '@/state/network'
import { usePrefs } from '@/state/prefs'
import { useSliceRuns } from '@/state/sliceRuns'
import { useTeamRuns } from '@/state/teamRuns'
import { readRuns } from '@/slices/sync'
import { useThreads } from '@/state/threads'
import { NewChatSheet } from '@/screens/NewChat'
import { ScreenScroll } from '@/screens/Screen'
import { refreshAll, useCaughtUp } from '@/screens/lifecycle'
import { WhatsNewCard } from '@/screens/WhatsNew'
import { notesFor, shouldAnnounce } from '@/whatsNew'
import { ThreadSections } from '@/screens/ThreadSections'
import { ThreadActions } from '@/screens/ThreadActions'
import { NeedsYou } from '@/screens/NeedsYou'
import { ProjectTree, RunRow } from '@/screens/ProjectTree'
import { filterChats } from '@/screens/homeSearch'
import { chatSections } from '@/screens/homeGroups'
import { askingRuns, homeProjects, kidsOf, knownRuns, outsideRuns, type AnyRun } from '@/screens/projectRows'
import { knownProjects, placesOf } from '@/screens/places'
import { OFFLINE, projectName, reconnectingText } from '@/screens/names'

/** Coming back to Home reads the runs again, but not more often than this. */
const RUNS_FRESH_MS = 10_000

/**
 * The Orchestrator runs of every environment, read when Home comes into view (once per environment, as Mission Control
 * does it). Until one answers, its runs are the copies saved last.
 */
function useRuns() {
  const envs = useEnvs(st => st.envs)
  const instances = useEnvs(st => st.instances)
  const saved = useTeamRuns(st => st.runs)
  // Kept by `readRuns` as they are now: a run that is gone there is gone here.
  const slices = useSliceRuns(st => st.runs)
  const [read, setRead] = useState<Record<string, TeamRun[]>>({})
  const at = useRef(new Map<string, number>())
  const places = placesOf(envs, instances).map(p => `${p.env.id}/${p.instance}`).join('\n')

  const load = useCallback(async (force: boolean) => {
    const now = Date.now()
    const { envs, instances } = useEnvs.getState()
    await Promise.all(placesOf(envs, instances).map(async ({ env, instance }) => {
      const key = `${env.id}/${instance}`
      if (!force && now - (at.current.get(key) ?? 0) < RUNS_FRESH_MS) return
      at.current.set(key, now)
      try {
        const { teams } = await readRuns({ hostId: env.id, instance })
        setRead(all => ({ ...all, [key]: teams }))
      } catch {
        // Out of reach: what was read or saved before stays, and the next look tries again.
        at.current.delete(key)
      }
    }))
  }, [])
  // `places` grows as the environments answer.
  useFocusEffect(useCallback(() => { void load(false) }, [load, places]))

  const runs = useMemo(() => {
    const ids = new Set(envs.map(e => e.id))
    return [...knownRuns(read, saved), ...Object.values(slices).map(x => x.run)].filter(r => ids.has(envOf(r.projectPath)?.hostId ?? ''))
  }, [read, saved, slices, envs])
  return { runs, reload: useCallback(() => load(true), [load]) }
}

/**
 * Home, the desktop's sidebar on a phone: how much needs you across every project, then the projects as folders with
 * their run and their chats under them, each once. Settings > Chats turns it into one list by status. New chat is in the header. The
 * environments themselves are in Settings; one that is out of reach still shows here, as a banner and on its projects.
 * With nothing saved yet it teaches the way in: scan the share code Mango shows on the computer, or paste its link.
 */
export default function Home() {
  const s = useStyles()
  const tr = useT()
  const router = useRouter()
  const now = useNow()
  const threads = useThreads(st => st.threads)
  const chatsLoaded = useThreads(st => st.loaded)
  const elsewhere = useThreads(st => st.elsewhere)
  const missionControl = usePrefs(st => st.plugins.includes('mission-control'))
  const homeView = usePrefs(st => st.homeView)
  const seenVersion = usePrefs(st => st.seenVersion)
  const prefsLoaded = usePrefs(st => st.loaded)
  const loaded = useEnvs(st => st.loaded)
  const envs = useEnvs(st => st.envs)
  const status = useEnvs(st => st.status)
  const instances = useEnvs(st => st.instances)
  const scanned = useEnvs(st => st.projects)
  const offline = useNetwork(st => st.online === false)
  const caughtUp = useCaughtUp(st => st.once)
  const firstRead = useFirstRead()
  const { runs, reload } = useRuns()
  const [refreshing, setRefreshing] = useState(false)
  /** New chat: in a project, or anywhere. The path stays while the sheet slides away. */
  const [newChat, setNewChat] = useState<{ open: boolean; path?: string }>({ open: false })
  const [query, setQuery] = useState('')
  /** A row was long-pressed (or a swipe asks first): that chat's sheet. */
  const [actionsFor, setActionsFor] = useState<string | null>(null)

  // Chats of saved environments only.
  const here = useMemo(() => {
    const ids = new Set(envs.map(e => e.id))
    return Object.values(threads).filter(th => ids.has(envOf(th.projectPath)?.hostId ?? ''))
  }, [threads, envs])
  const kids = useMemo(() => kidsOf(here), [here])
  const places = useMemo(() => placesOf(envs, instances), [envs, instances])
  const found = useMemo(() => knownProjects(places, scanned, threads).map(p => p.path), [places, scanned, threads])
  const projects = useMemo(() => homeProjects(here, kids, runs, elsewhere, found), [here, kids, runs, elsewhere, found])
  /** Top-level and not put away. A team's chats belong to their run; a search still finds them. */
  const every = here.filter(th => !th.archived && !th.parentId)
  const chats = outsideRuns(every, runs)

  // Offline, every environment is out of reach: one banner says why, not one per environment.
  const broken = offline ? [] : envs.filter(e => status[e.id]?.state === 'error')
  const reconnecting = offline ? [] : envs.filter(e => status[e.id]?.state === 'reconnecting')
  const searching = query.trim() !== ''
  const results = searching ? filterChats(every, query) : []
  /** No chat and no run that this phone knows of. The projects found in the environments may still be listed. */
  const nothing = projects.every(p => !p.live.length && !p.archived.length && !p.run)

  // The notes of the version this app is, once after an update (not on a first run, nor before the saved choice is read).
  const version = Constants.expoConfig?.version ?? '–'
  const notes = notesFor(version)
  const announce = prefsLoaded && !!notes && shouldAnnounce(seenVersion, version, true, envs.length > 0)

  const refresh = async () => {
    setRefreshing(true)
    try { await Promise.all([refreshAll(), reload()]) } finally { setRefreshing(false) }
  }

  const open = (id: string) => router.push({ pathname: '/chat/[id]', params: { id } })
  const openProject = (path: string) => router.push({ pathname: '/project', params: { path } })
  const openRun = (run: AnyRun) => router.push({ pathname: '/team', params: { path: run.projectPath, id: run.id } })
  const start = (path?: string) => setNewChat({ open: true, path })

  const header = (
    <Stack.Screen
      options={{
        headerLeft: () => missionControl
          ? <IconButton icon={Radar} label="Mission Control" onPress={() => router.push('/plugins/mission-control')} />
          : null,
        headerRight: () => (
          <View style={s.headerButtons}>
            {envs.length ? <IconButton icon={SquarePen} label={tr('shell.chat.new')} onPress={() => start()} /> : null}
            <IconButton icon={Settings} label={tr('settings.title')} onPress={() => router.push('/settings')} />
          </View>
        ),
      }}
    />
  )

  if (!loaded || !chatsLoaded) {
    return <View style={s.center}>{header}<Status label={tr('shell.sidebar.loading')} tone="busy" /></View>
  }

  if (!envs.length) {
    return (
      <ScreenScroll ground="app">
        {header}
        <EmptyState
          mark={<MangoMark size={44} />}
          title={tr('m.home.joinTitle')}
          body={tr('m.home.joinHint')}
          style={s.empty}
          action={(
            <View style={s.actions}>
              <Button label={tr('m.home.scan')} variant="primary" icon={QrCode} block onPress={() => router.push({ pathname: '/join', params: { scan: '1' } })} />
              <Button label={tr('m.home.paste')} icon={ClipboardPaste} block onPress={() => router.push('/join')} />
              <Button label={tr('m.home.addServer')} variant="ghost" icon={Server} block onPress={() => router.push('/add-server')} />
            </View>
          )}
        />
      </ScreenScroll>
    )
  }

  const current = projects.flatMap(p => (p.run && !p.runSettled ? [p.run] : []))
  const asking = searching ? [] : askingRuns(runs, here, elsewhere, tr)
  const runRow = (run: AnyRun, needsYou: boolean) =>
    <RunRow key={run.id} run={run} now={now} needsYou={needsYou} projectName={projectName(run.projectPath)} onPress={() => openRun(run)} />
  const others = current.filter(run => !asking.includes(run))
  const list = { elsewhere, now, withProject: true, onOpen: open, onLongPress: setActionsFor }
  const reads = places.map(p => firstRead[`${p.env.id}/${p.instance}`])
  const simulated = !backend.real
  const tree = projects.length
    ? (
        <ProjectTree
          projects={projects}
          kids={kids}
          now={now}
          simulated={simulated}
          onOpen={open}
          onLongPress={setActionsFor}
          onProject={openProject}
          onRun={openRun}
          onNewChat={start}
        />
      )
    : null

  /** What to say while no chat is known: that there are none only once every environment has said so. */
  const none = () => {
    // The banner says why nothing can be known.
    if (offline || broken.length || reconnecting.length) return null
    if (!caughtUp || reads.includes('reading') || envs.some(e => status[e.id]?.state === 'checking')) {
      return <View style={s.wait}><Status label={tr('shell.sidebar.loading')} tone="busy" /></View>
    }
    if (!places.length) return <EmptyState title={tr('m.tools.nowhere')} body={tr('m.tools.nothingRuns')} />
    if (reads.some(r => r !== 'read')) {
      return <EmptyState title={tr('m.home.unread')} body={tr('m.tools.noAnswer')} action={<Button label={tr('common.actions.retry')} loading={refreshing} onPress={refresh} />} />
    }
    return (
      <EmptyState
        title={tr('m.home.empty')}
        body={tr('m.home.emptyHint')}
        action={<Button label={tr('shell.chat.new')} variant="primary" icon={Plus} onPress={() => start()} />}
      />
    )
  }

  const body = () => {
    if (searching) {
      return results.length
        ? <ThreadSections {...list} chats={results} searching />
        : <EmptyState title={tr('m.home.noMatch')} body={tr('m.home.noMatchHint', { query: query.trim() })} />
    }
    if (nothing) return <>{none()}{tree}</>
    // By status there is nothing to show while every chat is archived: the folders lead to them.
    if (homeView === 'status' && (chats.length || current.length)) {
      return (
        <>
          <ThreadSections {...list} chats={chats} needsToo={asking.map(run => runRow(run, true))} />
          {others.length ? <ListSection title={tr('shell.sidebar.runs')}>{others.map(run => runRow(run, false))}</ListSection> : null}
          {simulated ? <Badge label={tr('shell.usage.simulated')} dashed /> : null}
        </>
      )
    }
    return (
      <>
        <NeedsYou chats={chatSections(chats, id => elsewhere[id], true).needs} runs={asking} now={now} onOpen={open} onRun={openRun} />
        {tree}
      </>
    )
  }

  return (
    <ScreenScroll ground="app" refreshing={refreshing} onRefresh={refresh}>
      {header}
      {offline ? <Banner title={OFFLINE.title} message={OFFLINE.message} /> : null}
      {reconnecting.length ? <Banner message={reconnectingText(reconnecting.map(e => e.name))} /> : null}

      {broken.length
        ? (
            <Banner
              tone="error"
              title={broken.length === 1 ? tr('m.home.cantReach', { name: broken[0]!.name }) : tr('m.home.cantReachSome', {}, broken.length)}
              message={broken.length === 1 ? (sayText(status[broken[0]!.id]?.message ?? '', tr) || tr('m.home.noAnswer')) : broken.map(e => e.name).join(', ')}
              action={(
                <ButtonRow>
                  <Button label={tr('common.actions.retry')} size="sm" loading={refreshing} onPress={refresh} />
                  <Button label={tr('settings.nav.environments')} size="sm" variant="ghost" onPress={() => router.push('/settings/environments')} />
                </ButtonRow>
              )}
            />
          )
        : null}

      {announce && notes && !searching
        ? (
            <WhatsNewCard
              release={notes}
              onMore={() => { usePrefs.getState().set('seenVersion', version); router.push('/settings/about') }}
              onDismiss={() => usePrefs.getState().set('seenVersion', version)}
            />
          )
        : null}

      {every.length ? <SearchField label={tr('m.home.search')} value={query} onChangeText={setQuery} /> : null}
      {body()}

      {actionsFor ? <ThreadActions threadId={actionsFor} visible onClose={() => setActionsFor(null)} /> : null}
      <NewChatSheet
        visible={newChat.open}
        path={newChat.path}
        onClose={() => setNewChat(n => ({ ...n, open: false }))}
        onCreated={(id) => { setNewChat(n => ({ ...n, open: false })); open(id) }}
      />
    </ScreenScroll>
  )
}

const useStyles = makeStyles(t => ({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.bgApp },
  wait: { alignItems: 'center', paddingVertical: space[8] },
  empty: { paddingTop: space[12] },
  actions: { alignSelf: 'stretch', width: 280, gap: space[2] },
  headerButtons: { flexDirection: 'row', alignItems: 'center' },
}))
