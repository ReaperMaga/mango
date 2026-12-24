import { useStrings } from '@/state/strings'
import { useState } from 'react'
import { View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import Constants from 'expo-constants'
import { useShallow } from 'zustand/react/shallow'
import { ClipboardPaste, Folder, Folders, MessagesSquare, Plus, QrCode, Radar, SearchX, Server, Settings, SquarePen } from 'lucide-react-native'
import { makeStyles, space, useTheme } from '@/theme'
import { hasUnreadResult } from '~/types/chat'
import { Badge, Banner, Button, EmptyState, IconButton, ListRow, ListSection, MangoMark, RipenessDot, SearchField, Segmented, Spinner, dotStatus } from '@/ui'
import { useNow } from '@/chat'
import { shortAgo } from '@/chat/time'
import { backend } from '@/remote'
import { envOf } from '@/remote/chatSync'
import { useEnvs } from '@/state/envs'
import { useNetwork } from '@/state/network'
import { usePrefs } from '@/state/prefs'
import { useThreads } from '@/state/threads'
import { NewChatSheet } from '@/screens/NewChat'
import { ScreenScroll } from '@/screens/Screen'
import { refreshAll } from '@/screens/lifecycle'
import { EnvironmentsGlance, StartChats } from '@/screens/HomeStart'
import { WhatsNewCard } from '@/screens/WhatsNew'
import { notesFor, shouldAnnounce } from '@/whatsNew'
import { ThreadSections } from '@/screens/ThreadSections'
import { ThreadActions } from '@/screens/ThreadActions'
import { filterChats } from '@/screens/homeSearch'
import { groupByProject, groupSummary, needsYou } from '@/screens/homeGroups'
import { OFFLINE, placeOf, reconnectingText } from '@/screens/names'


/**
 * Home: chats by what to do about them (Needs you, Working, Settled, across every environment), or
 * a folder per project to open: a switch under the header picks, and Settings > Chats sets which
 * one opens first. Chats that need the person stay on top of the project folders too. New chat is in the header. The environments themselves are
 * in Settings; an unreachable one still shows here, as a banner. With nothing saved yet it teaches
 * the way in: scan the share code Mango shows on the computer, or paste its link.
 */
export default function Home() {
  const s = useStyles()
  const tr = useStrings()
  const t = useTheme()
  const router = useRouter()
  const now = useNow()
  const elsewhere = useThreads(st => st.elsewhere)
  const missionControl = usePrefs(st => st.plugins.includes('mission-control'))
  const homeView = usePrefs(st => st.homeView)
  const seenVersion = usePrefs(st => st.seenVersion)
  const prefsLoaded = usePrefs(st => st.loaded)
  const loaded = useEnvs(st => st.loaded)
  const envs = useEnvs(st => st.envs)
  const status = useEnvs(st => st.status)
  const [refreshing, setRefreshing] = useState(false)
  const [newChat, setNewChat] = useState(false)
  /** A project chip was tapped: the new chat starts there. */
  const [startIn, setStartIn] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  /** A row was long-pressed (or a swipe asks first): that chat's sheet. */
  const [actionsFor, setActionsFor] = useState<string | null>(null)

  // Chats of saved environments only: top-level and not put away, latest first.
  const all = useThreads(useShallow(st => Object.values(st.threads).filter(th => !th.archived && !th.parentId)))
  const ids = new Set(envs.map(e => e.id))
  const chats = all.filter(th => ids.has(envOf(th.projectPath)?.hostId ?? '')).sort((a, b) => b.updatedAt - a.updatedAt)
  const needs = chats.filter(needsYou)
  const offline = useNetwork(st => st.online === false)
  // Offline, every environment is out of reach: one banner says why, not one per environment.
  const broken = offline ? [] : envs.filter(e => status[e.id]?.state === 'error')
  const reconnecting = offline ? [] : envs.filter(e => status[e.id]?.state === 'reconnecting')
  const searching = query.trim() !== ''
  const results = searching ? filterChats(chats, query) : chats
  const projects = groupByProject(chats)
  const folders = homeView === 'projects' ? projects : []

  // The notes of the version this app is, once after an update (not on a first run, nor before the saved choice is read).
  const version = Constants.expoConfig?.version ?? '–'
  const notes = notesFor(version)
  const announce = prefsLoaded && !!notes && shouldAnnounce(seenVersion, version, true, envs.length > 0)

  const refresh = async () => {
    setRefreshing(true)
    try { await refreshAll() } finally { setRefreshing(false) }
  }

  const open = (id: string) => router.push({ pathname: '/chat/[id]', params: { id } })

  const header = (
    <Stack.Screen
      options={{
        headerLeft: () => missionControl
          ? <IconButton icon={Radar} label="Mission Control" onPress={() => router.push('/plugins/mission-control')} />
          : null,
        headerRight: () => (
          <View style={s.headerButtons}>
            {envs.length ? <IconButton icon={SquarePen} label={tr('New chat')} onPress={() => setNewChat(true)} /> : null}
            <IconButton icon={Settings} label={tr('Settings')} onPress={() => router.push('/settings')} />
          </View>
        ),
      }}
    />
  )

  if (!loaded) {
    return <View style={s.center}>{header}<Spinner size={18} label="Loading" /></View>
  }

  if (!envs.length) {
    return (
      <ScreenScroll ground="app">
        {header}
        <EmptyState
          mark={<MangoMark size={44} />}
          title="Open an environment"
          body="In Mango on your computer, share an environment and scan its code here, or paste the link it gives you. Chats then sync both ways."
          style={s.empty}
          action={(
            <View style={s.actions}>
              <Button label="Scan share code" variant="primary" icon={QrCode} block onPress={() => router.push({ pathname: '/join', params: { scan: '1' } })} />
              <Button label="Paste link" icon={ClipboardPaste} block onPress={() => router.push('/join')} />
              <Button label="Add a server" variant="ghost" icon={Server} block onPress={() => router.push('/add-server')} />
            </View>
          )}
        />
      </ScreenScroll>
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
              title={broken.length === 1 ? `Can't reach ${broken[0]!.name}` : `Can't reach ${broken.length} environments`}
              message={broken.length === 1 ? (status[broken[0]!.id]?.message ?? 'It did not answer.') : broken.map(e => e.name).join(', ')}
              action={<Button label={tr('Settings')} size="sm" onPress={() => router.push('/settings')} />}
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

      {envs.length > 0
        ? (
            <Segmented
              label="Home list"
              style={s.switch}
              options={[{ value: 'latest', label: tr('Chats'), icon: MessagesSquare }, { value: 'projects', label: tr('Projects'), icon: Folders }]}
              value={homeView}
              onChange={v => usePrefs.getState().set('homeView', v)}
            />
          )
        : null}

      {envs.length > 0 && chats.length > 0
        ? <SearchField label={tr('Search chats')} value={query} onChangeText={setQuery} />
        : null}

      {searching
        ? (results.length
            ? <ThreadSections chats={results} elsewhere={elsewhere} now={now} withProject searching onOpen={open} onLongPress={setActionsFor} />
            : <EmptyState icon={SearchX} title={tr('No chats match')} body={`Nothing in your chats has “${query.trim()}”. Search reads titles, projects and what was said.`} />)
        : null}

      {!searching && homeView === 'projects' && needs.length
        ? <ThreadSections chats={needs} elsewhere={elsewhere} now={now} withProject onOpen={open} onLongPress={setActionsFor} />
        : null}

      {!searching && homeView === 'projects' && folders.length
        ? (
            <ListSection title={tr('Projects')} aside={backend.real ? undefined : <Badge label={tr('Simulated')} dashed />}>
              {folders.map((g) => {
                const env = envs.find(e => e.id === envOf(g.path)?.hostId) ?? null
                const unseen = !!g.top && (hasUnreadResult(g.top) || g.top.status === 'waiting')
                return (
                  <ListRow
                    key={g.path}
                    title={g.name}
                    subtitle={`${placeOf(g.path, env)} · ${groupSummary(g)}`}
                    detail={shortAgo(g.latest, now)}
                    leading={g.top
                      ? <RipenessDot status={dotStatus(g.top)} unseen={unseen} size={14} />
                      : <Folder size={20} strokeWidth={1.75} color={t.colors.fgFaint} />}
                    onPress={() => router.push({ pathname: '/project', params: { path: g.path } })}
                  />
                )
              })}
            </ListSection>
          )
        : null}

      {!searching && homeView === 'latest' && chats.length
        ? <ThreadSections chats={chats} elsewhere={elsewhere} now={now} withProject firstAside={backend.real ? undefined : <Badge label={tr('Simulated')} dashed />} onOpen={open} onLongPress={setActionsFor} />
        : null}

      {!chats.length
        ? (
            <EmptyState
              icon={MessagesSquare}
              title={tr('No chats yet')}
              body="Start one in any project of your environments. Chats started on your computer show up here too."
              action={<Button label={tr('New chat')} variant="primary" icon={Plus} onPress={() => setNewChat(true)} />}
            />
          )
        : null}

      {searching ? null : <StartChats projects={projects} onStart={setStartIn} />}
      {searching ? null : <EnvironmentsGlance envs={envs} status={status} onOpen={() => router.push('/settings/environments')} />}

      <NewChatSheet visible={startIn !== null} path={startIn ?? undefined} onClose={() => setStartIn(null)} onCreated={(id) => { setStartIn(null); open(id) }} />
      {actionsFor ? <ThreadActions threadId={actionsFor} visible onClose={() => setActionsFor(null)} /> : null}
      <NewChatSheet visible={newChat} onClose={() => setNewChat(false)} onCreated={(id) => { setNewChat(false); open(id) }} />
    </ScreenScroll>
  )
}

const useStyles = makeStyles(t => ({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.bgApp },
  empty: { paddingTop: space[12] },
  actions: { alignSelf: 'stretch', width: 280, gap: space[2] },
  headerButtons: { flexDirection: 'row', alignItems: 'center' },
  switch: { alignSelf: 'stretch' },
}))
