import type { PermissionMode } from '~/agents/types'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AppState, Linking, View } from 'react-native'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { CirclePlay, ExternalLink, FileDiff, Files, GitBranch, Globe, History, Network, Plus, ShieldCheck, SquarePen, SquareTerminal, Tag, Terminal } from 'lucide-react-native'
import { useT, type Translate } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, DRAWN, EmptyState, icon, IconButton, ListRow, ListSection, Status, Text } from '@/ui'
import { useNow } from '@/chat'
import { RunRow } from '@/screens/ProjectTree'
import { ThreadSections } from '@/screens/ThreadSections'
import { currentRun, envTrouble, kidsOf, projectChats } from '@/screens/projectRows'
import { backend } from '@/remote'
import { envOf, syncEnv, useFirstRead } from '@/remote/chatSync'
import { LIVE_LIST_MS, startPolling } from '@/screens/livePoll'
import { useLiveChats } from '@/screens/useLiveChats'
import type { GitState } from '@/remote/types'
import { onFilesChanged } from '@/agents/run'
import { useEnvs } from '@/state/envs'
import { useNetwork } from '@/state/network'
import { useThreads } from '@/state/threads'
import { useReleases } from '@/state/releases'
import { useSliceRuns } from '@/state/sliceRuns'
import { useTeamRuns } from '@/state/teamRuns'
import { readRuns } from '@/slices/sync'
import { isActive, latestRelease, sortReleases, type ReleaseEntry } from '~/utils/releaseRuns'
import { usePrefs } from '@/state/prefs'
import { MODES, modeForProject } from '@/state/prefsModel'
import { OptionSheet } from '@/screens/OptionSheet'
import { ForgeMark } from '@/screens/ForgeMark'
import { NewChatSheet } from '@/screens/NewChat'
import { ScreenScroll } from '@/screens/Screen'
import { ThreadActions } from '@/screens/ThreadActions'
import { OFFLINE, messageOf, placeOf, projectName, reconnectingText } from '@/screens/names'
import { repoWebUrl } from '@/remote/forge'
import type { GhRepoLink } from '~/types/ipc'
import type { Orchestration } from '~/types/orchestration'
import type { Releases } from '@/remote/releases'
import { forgeName, siteName } from '~/utils/forge'

/**
 * A project: its Orchestrator run, its chats in the desktop's list order (forks and called chats under theirs, settled
 * and archived ones folded away), and its tools in groups: the code, what runs, the forge it lives on, and the project's own choices.
 */
export default function ProjectScreen() {
  const tr = useT()
  const t = useTheme()
  const s = useStyles()
  const router = useRouter()
  const now = useNow()
  const elsewhere = useThreads(st => st.elsewhere)
  const { path = '' } = useLocalSearchParams<{ path: string }>()
  const at = envOf(path)
  const env = useEnvs(st => (at ? st.envs.find(e => e.id === at.hostId) ?? null : null))
  const envsLoaded = useEnvs(st => st.loaded)
  const statuses = useEnvs(st => st.status)
  const instances = useEnvs(st => st.instances)
  const status = at ? statuses[at.hostId] : undefined
  const offline = useNetwork(st => st.online === false)
  const threads = useThreads(st => st.threads)
  const [git, setGit] = useState<GitState | null>(null)
  const [gitError, setGitError] = useState<string | null>(null)
  const [repo, setRepo] = useState<GhRepoLink | null>(null)
  const [newChat, setNewChat] = useState(false)
  const [pickingMode, setPickingMode] = useState(false)
  const ownMode = usePrefs(st => st.projectModes[path])
  const startMode = usePrefs(st => modeForProject(st, path))
  const defaultMode = usePrefs(st => st.defaultMode)
  const [actionsFor, setActionsFor] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  /** Whether the chats kept in the environment have been read: only then does an empty list mean that there are none. */
  const read = useFirstRead(st => (at ? st[`${at.hostId}/${at.instance}`] : undefined)) ?? 'reading'
  const releases = useReleases(st => st.lists[path])
  // The last saved copy first, so the run shows while offline or before the environment answers.
  const [teams, setTeams] = useState<Orchestration[]>(() => Object.values(useTeamRuns.getState().runs).map(x => x.run))
  const slices = useSliceRuns(st => st.runs)
  const runs = useMemo(() => [...teams, ...Object.values(slices).map(x => x.run)], [teams, slices])
  const run = currentRun(runs, path)
  const here = useMemo(() => Object.values(threads).filter(c => c.projectPath === path || c.worktree === path), [threads, path])
  const kids = useMemo(() => kidsOf(here), [here])
  const { live, archived } = useMemo(() => projectChats(here, runs), [here, runs])

  const readGit = useCallback(async () => {
    try {
      setGit(await backend.gitState(path))
      setGitError(null)
    } catch (e) {
      setGitError(messageOf(e))
    }
  }, [path])

  const loadRuns = useCallback(async () => {
    const { teams } = await readRuns(path)
    setTeams(teams.map(x => x.run))
  }, [path])

  const load = useCallback(async () => {
    if (!at || !useEnvs.getState().byId(at.hostId)) return
    // The repository on GitHub or the project on GitLab, for its group (read from the git remotes, kept for the session).
    void backend.ghRepo(path).then(setRepo, () => {})
    // Releases quietly beside it, for the row's line (a read under 30s old is kept).
    void useReleases.getState().load(path, { quiet: true })
    await Promise.all([readGit(), syncEnv(at).catch(() => {})])
    // `at` is derived from `path`, which is the real dependency.
  }, [path, readGit]) // eslint-disable-line react-hooks/exhaustive-deps

  useFocusEffect(useCallback(() => { void load() }, [load]))
  // How far the run is, while this page is on screen. A failed look keeps the last copy.
  useFocusEffect(useCallback(() => startPolling(loadRuns, LIVE_LIST_MS, {
    immediate: true,
    canRun: () => AppState.currentState === 'active' && useNetwork.getState().online !== false,
  }), [loadRuns]))
  // Another computer's runs show up on the list's dots without a pull to refresh.
  useLiveChats(path, LIVE_LIST_MS)
  // A finished turn probably changed files: the count follows.
  useEffect(() => onFilesChanged((p) => { if (p === path || p.startsWith(`${path}/`)) void readGit() }), [path, readGit])

  const refresh = async () => {
    setRefreshing(true)
    try { await Promise.all([load(), loadRuns().catch(() => {})]) } finally { setRefreshing(false) }
  }
  const retry = async () => {
    if (at) await useEnvs.getState().refresh(at.hostId)
    await refresh()
  }

  const open = (id: string) => router.push({ pathname: '/chat/[id]', params: { id } })
  const tool = (name: 'git' | 'files' | 'actions' | 'terminal' | 'browser') => () => router.push({ pathname: '/workspace', params: { path, tool: name } })
  const name = projectName(path)
  const place = placeOf(path, env)
  const changes = git?.changes.length ?? 0
  const url = repo ? repoWebUrl(repo) : null
  const gitlab = repo?.provider === 'gitlab'
  const release = useMemo(() => (releases?.data ? releaseLine(releases.data, tr) : null), [releases?.data, tr])
  // One banner says that the environment is out of reach, not every row that could not be read.
  const unreachable = offline || status?.state === 'error' || status?.state === 'reconnecting'
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }

  const header = (
    <Stack.Screen
      options={{
        title: name,
        headerTitle: () => (
          <View style={s.title} accessible accessibilityRole="header" accessibilityLabel={place ? `${name}, ${place}` : name}>
            <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.2}>{name}</Text>
            {place ? <Text variant="caption" tone="subtle" numberOfLines={1} maxFontSizeMultiplier={1.2}>{place}</Text> : null}
          </View>
        ),
        headerRight: env ? () => <IconButton icon={SquarePen} label={tr('shell.chat.new')} onPress={() => setNewChat(true)} /> : undefined,
      }}
    />
  )

  /** In place of the open chats. That there are no chats at all is only said once they were read. */
  const none = () => {
    if (unreachable) return null
    if (read === 'reading') return <View style={s.loading}><Status label={tr('shell.sidebar.loading')} tone="busy" /></View>
    if (read === 'failed') {
      return (
        <EmptyState
          title={tr('m.home.unread')}
          body={envTrouble(path, statuses, instances, tr)?.text ?? tr('m.tools.noAnswer')}
          action={<Button label={tr('common.actions.retry')} loading={refreshing} onPress={retry} />}
        />
      )
    }
    if (here.length || run) {
      return (
        <ListSection title={tr('shell.status.working')}>
          <ListRow title={tr('shell.chat.new')} titleTone="muted" leading={<Plus {...gray} />} accessory="none" onPress={() => setNewChat(true)} />
        </ListSection>
      )
    }
    return (
      <EmptyState
        title={tr('m.home.empty')}
        body={tr('m.tools.noChatsHint')}
        action={<Button label={tr('shell.chat.new')} variant="primary" icon={Plus} onPress={() => setNewChat(true)} />}
      />
    )
  }

  if (envsLoaded && !env) {
    return (
      <ScreenScroll>
        {header}
        <EmptyState
          title={tr('m.tools.envGone')}
          body={tr('m.tools.envGoneHint')}
          action={<Button label={tr('m.envs.join')} onPress={() => router.push('/join')} />}
        />
      </ScreenScroll>
    )
  }

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
      {header}

      {offline
        ? <Banner title={OFFLINE.title} message={OFFLINE.message} />
        : status?.state === 'reconnecting'
          ? <Banner message={reconnectingText([env?.name ?? ''])} />
          : status?.state === 'error'
            ? (
                <Banner
                  tone="error"
                  title={tr('envs.instance.unreachable', { name: env?.name ?? '' })}
                  message={sayText(status.message ?? '', tr) || tr('m.tools.noAnswer')}
                  action={<Button label={tr('common.actions.retry')} size="sm" loading={refreshing} onPress={retry} />}
                />
              )
            : null}

      {run
        ? (
            <ListSection title={tr('shell.sidebar.runs')}>
              <RunRow run={run} now={now} onPress={() => router.push({ pathname: '/team', params: { path, id: run.id } })} />
            </ListSection>
          )
        : null}

      {live.length ? null : none()}
      <ThreadSections chats={live} archived={archived} kids={kids} elsewhere={elsewhere} now={now} onOpen={open} onLongPress={setActionsFor} />

      <ListSection title={tr('m.tools.code')}>
        <ListRow
          title={tr('shell.tools.changes')}
          leading={<FileDiff {...gray} />}
          subtitle={unreachable ? undefined : gitError ?? (git && !git.repo ? tr('git.log.notRepo') : undefined)}
          subtitleTone={gitError ? 'error' : 'subtle'}
          subtitleLines={3}
          detail={gitError ? undefined : git ? (changes ? String(changes) : undefined) : unreachable ? undefined : tr('m.tools.reading')}
          accessibilityHint={changes ? tr('shell.titlebar.changed', undefined, changes) : undefined}
          onPress={() => router.push({ pathname: '/changes', params: { path } })}
        />
        {git && !git.repo
          ? null
          : (
              <>
                <ListRow
                  title={tr('m.git.title')}
                  titleLines={2}
                  leading={<GitBranch {...gray} />}
                  trailing={git ? <End text={git.branch ?? tr('m.git.detached')} mono={!!git.branch} /> : undefined}
                  accessibilityHint={git ? git.branch ?? tr('m.git.detached') : undefined}
                  onPress={tool('git')}
                />
                <ListRow title={tr('shell.tools.gitLog')} leading={<History {...gray} />} onPress={() => router.push({ pathname: '/history', params: { path } })} />
              </>
            )}
        <ListRow title={tr('shell.tools.files')} leading={<Files {...gray} />} onPress={tool('files')} />
      </ListSection>

      <ListSection title={tr('m.tools.run')}>
        <ListRow title={tr('shell.tools.terminal')} leading={<SquareTerminal {...gray} />} onPress={tool('terminal')} />
        <ListRow title={tr('terminal.browser.label')} leading={<Globe {...gray} />} onPress={tool('browser')} />
      </ListSection>

      {repo
        ? (
            <ListSection title={forgeName(repo.provider)}>
              <ListRow title={tr(gitlab ? 'shell.tools.pipelines' : 'shell.tools.actions')} leading={<CirclePlay {...gray} />} onPress={tool('actions')} />
              <ListRow
                title={tr('shell.tools.releases')}
                leading={<Tag {...gray} />}
                subtitle={release?.doing ?? (!release && releases?.error && !unreachable ? tr('m.tools.unavailable') : undefined)}
                subtitleTone={release?.tone ?? 'subtle'}
                detail={release ? release.latest : releases?.loading ? tr('m.tools.reading') : undefined}
                onPress={() => router.push({ pathname: '/releases', params: { path } })}
              />
              {url
                ? (
                    <ListRow
                      title={tr('links.openOn', { site: siteName(repo.provider, repo.host) })}
                      titleLines={2}
                      leading={<ForgeMark provider={repo.provider} />}
                      accessory="none"
                      trailing={<End text={`${repo.owner}/${repo.repo}`} mono icon={<ExternalLink {...gray} />} />}
                      accessibilityHint={`${repo.owner}/${repo.repo}. ${tr('m.tools.openRepo')}`}
                      onPress={() => { Linking.openURL(url).catch(() => {}) }}
                    />
                  )
                : null}
            </ListSection>
          )
        : null}

      <ListSection title={tr('m.tools.project')}>
        <ListRow title={tr('orchestrator.name')} leading={<Network {...gray} />} onPress={() => router.push({ pathname: '/team', params: { path } })} />
        <ListRow
          title={tr('settings.projects.permissions')}
          leading={<ShieldCheck {...gray} />}
          detail={tr(`general.modes.${startMode}.label`)}
          onPress={() => setPickingMode(true)}
        />
        <ListRow title={tr('rules.title')} leading={<Terminal {...gray} />} onPress={() => router.push({ pathname: '/settings/rules', params: { path } })} />
      </ListSection>

      <OptionSheet<PermissionMode | 'default'>
        visible={pickingMode}
        title={tr('settings.projects.permissions')}
        options={[
          { value: 'default', label: tr('m.tools.modeDefault'), hint: tr('m.tools.modeDefaultHint', { mode: tr(`general.modes.${defaultMode}.label`) }) },
          ...MODES.map(m => ({ value: m, label: tr(`general.modes.${m}.label`), hint: tr(`general.modes.${m}.hint`) })),
        ]}
        value={ownMode ?? 'default'}
        onChange={(v) => {
          const { projectModes, set } = usePrefs.getState()
          const next = { ...projectModes }
          if (v === 'default') delete next[path]
          else next[path] = v
          set('projectModes', next)
        }}
        onClose={() => setPickingMode(false)}
        footer={tr('m.tools.modeHint')}
      />
      <NewChatSheet
        visible={newChat}
        path={path}
        onClose={() => setNewChat(false)}
        onCreated={(id) => { setNewChat(false); open(id) }}
      />
      {actionsFor ? <ThreadActions threadId={actionsFor} visible onClose={() => setActionsFor(null)} /> : null}
    </ScreenScroll>
  )
}

/** What a row ends with when it can be long: it gives way in the middle. Read out as the row's hint. */
function End({ text, mono, icon: mark }: { text: string; mono?: boolean; icon?: ReactNode }) {
  const s = useStyles()
  return (
    <View style={[s.end, !mark && s.chevron]} {...DRAWN}>
      <Text variant={mono ? 'mono' : 'caption'} tone="subtle" numberOfLines={1} ellipsizeMode="middle" style={s.shrink}>{text}</Text>
      {mark ? <View style={s.mark}>{mark}</View> : null}
    </View>
  )
}

/** The Releases row: the latest tag at its end, and a second line only while a release builds or when its build failed. */
function releaseLine({ releases, runs, provider }: Releases, tr: Translate): { latest?: string; doing?: string; tone: 'running' | 'error' | 'subtle' } {
  const entry = (e: ReleaseEntry) => (e.kind === 'release' ? e.release.tag : e.why === 'trial' ? tr('releases.trialBuild') : e.run.headBranch ?? tr('releases.releaseBuild'))
  const latest = latestRelease(releases)?.tag
  const under = sortReleases(releases, runs, provider).inProgress
  const building = under.filter(e => e.run && isActive(e.run.state))
  if (building.length) {
    return { latest, tone: 'running', doing: building.length === 1 ? tr('m.tools.building', { name: entry(building[0]!) }) : tr('m.tools.buildsRunning', undefined, building.length) }
  }
  const failed = under.find(e => e.run?.state === 'failure')
  if (failed) return { latest, tone: 'error', doing: tr('m.tools.buildFailed', { name: entry(failed) }) }
  return { latest, tone: 'subtle' }
}

const useStyles = makeStyles(() => ({
  title: { alignItems: 'center', maxWidth: 240 },
  loading: { paddingVertical: space[8], alignItems: 'center' },
  // Short enough that the row's own name stays whole beside a long branch.
  end: { flexShrink: 1, minWidth: 0, maxWidth: 136, flexDirection: 'row', alignItems: 'center', gap: space[2] },
  /** As near to the chevron as a row's `detail`. */
  chevron: { marginRight: -6 },
  mark: { flexShrink: 0 },
  shrink: { flexShrink: 1 },
}))
