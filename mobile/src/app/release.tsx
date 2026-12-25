import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Linking, View } from 'react-native'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ExternalLink } from 'lucide-react-native'
import type { GhRunAction, GhRunJob } from '~/types/ipc'
import { forgeName, siteName } from '~/utils/forge'
import { isActive, latestRelease, sortReleases, type ReleaseEntry } from '~/utils/releaseRuns'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { makeStyles, space } from '@/theme'
import { Banner, Button, ButtonRow, EmptyState, IconButton, Sheet, Status, edge, haptic, line } from '@/ui'
import { ReleaseDetail, RunDetail } from '@/chat/ReleaseDetail'
import { RUN_BUSY_MS, entryTitle, githubLink, runActions, runName, runQuestion } from '@/chat/releases'
import { readKey, useReleases } from '@/state/releases'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { BarTitle } from '@/screens/EnvActions'
import { messageOf } from '@/screens/names'
import { ScreenScroll } from '@/screens/Screen'
import { useForge } from '@/screens/useForge'
import { useWatching } from '@/screens/useWatching'

/**
 * One release, a release build without a release yet, or (`from=actions`) a workflow run or pipeline: the desktop's
 * Releases and Actions tool windows with one entry open. A job opens its log. At the foot, what can be done to its run,
 * each asked once first, since it changes something on GitHub or GitLab: the failed jobs again, all of it again, or
 * cancel it (a GitLab pipeline's run again is a new pipeline for the same ref). While its build runs and the screen is
 * in front, the run is read every 10s; when it ends, the list too.
 */
export default function ReleaseScreen() {
  const s = useStyles()
  const tr = useT()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const watching = useWatching()
  const { path = '', key = '', from = '' } = useLocalSearchParams<{ path: string; key: string; from: string }>()
  const isRun = from === 'actions' && key.startsWith('run:')
  const list = useReleases(st => st.lists[path])
  const read = useReleases(st => st.runs[readKey(path, key)])
  const runLists = useReleases(st => st.runLists)
  const known = useForge(path)
  const data = list?.data ?? null
  const provider = data?.provider ?? known?.provider ?? 'github'
  const host = data?.host ?? known?.host
  const site = siteName(provider, host)
  const sorted = useMemo(() => (data ? sortReleases(data.releases, data.runs, data.provider) : null), [data])
  const listed = sorted ? [...sorted.inProgress, ...sorted.releases].find(e => e.key === key) ?? null : null
  // A build without a release leaves the list once it ends; what was read of it still shows.
  const entry: ReleaseEntry | null = listed ?? (key.startsWith('run:') && read?.detail
    ? { kind: 'run', key, run: read.detail.run, why: read.detail.run.event === 'workflow_dispatch' ? 'trial' : 'tag' }
    : null)
  const latestTag = useMemo(() => (data ? latestRelease(data.releases)?.tag ?? null : null), [data])
  /** The runs the Actions screen read: the open one before its jobs are, and how long its workflow usually takes. */
  const others = useMemo(
    () => (isRun ? Object.entries(runLists).filter(([at]) => at.startsWith(`${path}\n`)).flatMap(([, l]) => l.runs ?? []) : []),
    [isRun, runLists, path],
  )
  const run = read?.detail?.run ?? entry?.run ?? (isRun ? others.find(r => `run:${r.id}` === key) : null) ?? null
  const acting = useReleases(st => (run ? st.acting[run.id] ?? null : null))
  const [actionError, setActionError] = useState<string | null>(null)
  const [asking, setAsking] = useState<GhRunAction | null>(null)
  const valid = key.startsWith('tag:') || /^run:\d+$/.test(key)

  const loadRun = useCallback(() => {
    if (path && valid) void useReleases.getState().loadRun(path, key)
  }, [path, key, valid])

  useFocusEffect(useCallback(() => {
    loadRun()
    // Opened from a notification or after a restart: the list too.
    if (path) void useReleases.getState().load(path)
  }, [loadRun, path]))

  // While it builds: read again every 10s.
  useEffect(() => {
    if (!watching || !read || read.loading || !read.detail || !isActive(read.detail.run.state)) return
    const id = setTimeout(loadRun, Math.max(0, RUN_BUSY_MS - (Date.now() - read.fetchedAt)))
    return () => clearTimeout(id)
  }, [watching, read, loadRun])

  // When it ends, the list follows (files, published).
  const was = useRef(read?.detail?.run.state)
  useEffect(() => {
    const now = read?.detail?.run.state
    if (was.current && isActive(was.current) && now && !isActive(now)) void useReleases.getState().load(path, { force: true, quiet: true })
    was.current = now
  }, [read?.detail?.run.state, path])

  const actions = runActions(run, isRun)
  // What was asked is no longer to be had (the run ended meanwhile): the question goes.
  const question = run && asking && actions.includes(asking) ? runQuestion(asking, run, provider, site) : null
  useEffect(() => { if (asking && !question) setAsking(null) }, [asking, question])

  const act = async (action: GhRunAction) => {
    if (!run) return
    setActionError(null)
    setAsking(null)
    haptic(action === 'cancel' ? 'warning' : 'select')
    try {
      await useReleases.getState().act(path, key, run.id, action)
    } catch (e) {
      setActionError(messageOf(e))
    }
  }
  const openJob = (j: GhRunJob, workflow: string) => {
    router.push({ pathname: '/check', params: { path, url: j.url, name: j.name, workflow } })
  }
  const again = () => { loadRun(); void useReleases.getState().load(path, { force: true, quiet: true }) }

  const page = githubLink(!isRun && entry?.kind === 'release' ? entry.release.url : run?.url, host)
  const title = !isRun && entry ? (entry.kind === 'release' ? entry.release.tag : entryTitle(entry)) : run ? runName(run) : key.startsWith('tag:') ? key.slice(4) : tr(`actions.title.${provider}`)

  const body = () => {
    if (isRun && run) return <RunDetail key={key} run={run} read={read} runs={others} provider={provider} onOpenJob={openJob} />
    if (!isRun && entry) {
      return (
        <ReleaseDetail
          key={entry.key}
          entry={entry}
          read={read}
          runs={data?.runs ?? []}
          host={host}
          provider={provider}
          latest={entry.kind === 'release' && entry.release.tag === latestTag}
          onOpenJob={openJob}
        />
      )
    }
    // A run is known from its own read, a release from the list.
    const error = key.startsWith('run:') ? read?.error : list?.error
    const reading = valid && !error && (key.startsWith('run:') ? !read?.detail : !data)
    if (reading) return <Status label={tr('links.reading', { forge: forgeName(provider) })} tone="busy" />
    if (error) {
      return (
        <Banner
          tone="error"
          title={tr(key.startsWith('run:') ? 'm.builds.runFailed' : 'm.builds.releasesFailed')}
          message={sayText(error, tr)}
          action={<Button label={tr('common.actions.retry')} size="sm" loading={!!(read?.loading || list?.loading)} onPress={again} />}
        />
      )
    }
    return <EmptyState title={tr('m.builds.gone')} body={tr('m.builds.goneBody', { site })} action={<Button label={tr('common.actions.back')} onPress={() => router.back()} />} />
  }

  return (
    <View style={s.screen}>
      <Stack.Screen
        options={{
          title,
          headerTitle: () => <BarTitle text={title} />,
          headerRight: page ? () => <IconButton icon={ExternalLink} label={tr('links.openOn', { site })} onPress={() => { Linking.openURL(page).catch(() => {}) }} /> : undefined,
        }}
      />
      <ScreenScroll refreshing={!!(read?.loading && read.detail)} onRefresh={again}>{body()}</ScreenScroll>

      {run && (actions.length || actionError)
        ? (
            <View style={[s.foot, { paddingBottom: Math.max(insets.bottom, space[2]) }]}>
              {actionError ? <Banner tone="error" message={actionError} onDismiss={() => setActionError(null)} /> : null}
              <ButtonRow>
                {actions.map(a => (
                  <Button
                    key={a}
                    label={runQuestion(a, run, provider, site).label}
                    variant={a === 'cancel' ? 'danger' : 'secondary'}
                    loading={acting === a}
                    disabled={!!acting}
                    haptic="select"
                    onPress={() => setAsking(a)}
                    style={s.action}
                  />
                ))}
              </ButtonRow>
            </View>
          )
        : null}

      <Sheet visible={!!question} title={title} onClose={() => setAsking(null)}>
        {question && asking
          ? (
              <ConfirmBox
                title={question.title}
                message={question.message}
                keepLabel={question.keep}
                actionLabel={question.action}
                danger={asking === 'cancel'}
                onKeep={() => setAsking(null)}
                onConfirm={() => void act(asking)}
              />
            )
          : null}
      </Sheet>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  foot: {
    gap: space[2],
    paddingHorizontal: edge.start,
    paddingTop: space[2],
    borderTopWidth: line.hair,
    borderTopColor: t.colors.lineSoft,
  },
  action: { flexGrow: 1 },
}))
