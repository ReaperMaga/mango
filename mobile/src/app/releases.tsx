import { useCallback, useEffect, useMemo, useState } from 'react'
import { Linking } from 'react-native'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { ExternalLink } from 'lucide-react-native'
import { forgeName, siteName } from '~/utils/forge'
import { entryState, isActive, latestRelease, sortReleases, stripeMark, type ReleaseEntry } from '~/utils/releaseRuns'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { Banner, Button, EmptyState, IconButton, ListRow, ListSection, SearchField, Status, Text } from '@/ui'
import { useNow } from '@/chat/time'
import { releaseState } from '@/chat/runState'
import { LIST_BUSY_MS, LIST_IDLE_MS, entryLine, entryTitle, githubLink, matches, releaseMarks } from '@/chat/releases'
import { MAX_RELEASES } from '@/remote/releases'
import { readKey, useNoForge, useReleases } from '@/state/releases'
import { StateEnd } from '@/screens/EnvActions'
import { ScreenScroll } from '@/screens/Screen'
import { useForgeProvider } from '@/screens/useForge'
import { useWatching } from '@/screens/useWatching'

/**
 * A project's GitHub or GitLab releases (the desktop's `ReleasesPanel.vue`): builds under way first
 * (a release whose workflow or pipeline runs, a draft whose build failed, a release workflow started by hand),
 * then every release, newest first. Read with gh or glab inside the environment. While on screen it is read
 * again: every 15s while something builds, every two minutes otherwise.
 */
export default function ReleasesScreen() {
  const tr = useT()
  const router = useRouter()
  const watching = useWatching()
  const { path = '' } = useLocalSearchParams<{ path: string }>()
  const list = useReleases(st => st.lists[path])
  const reads = useReleases(st => st.runs)
  const noForge = useNoForge(path)
  const known = useForgeProvider(path)
  const [query, setQuery] = useState('')
  const data = list?.data ?? null
  const provider = data?.provider ?? known
  const sorted = useMemo(() => (data ? sortReleases(data.releases, data.runs, data.provider) : null), [data])
  const latestTag = useMemo(() => (data ? latestRelease(data.releases)?.tag ?? null : null), [data])
  const mark = sorted ? stripeMark(sorted) : null
  const now = useNow(sorted?.inProgress.some(e => e.run && isActive(e.run.state)) ? 1000 : 30_000)

  const load = useCallback((force = false, quiet = false) => {
    if (path) void useReleases.getState().load(path, { force, quiet })
  }, [path])

  useFocusEffect(useCallback(() => { load() }, [load]))

  useEffect(() => {
    if (!watching || !list?.data || list.loading || list.error) return
    const wait = mark === 'running' ? LIST_BUSY_MS : LIST_IDLE_MS
    const id = setTimeout(() => load(true, true), Math.max(0, wait - (Date.now() - list.fetchedAt)))
    return () => clearTimeout(id)
  }, [watching, list, mark, load])

  const site = siteName(provider, data?.host)
  const web = data ? githubLink(`https://${data.host}/${data.owner}/${data.repo}${provider === 'gitlab' ? '/-' : ''}/releases`, data.host) : null
  const openWeb = (url: string) => { Linking.openURL(url).catch(() => {}) }
  const hit = (e: ReleaseEntry) => matches(query, entryTitle(e), e.kind === 'release' ? e.release.tag : e.run.headBranch)
  const building = sorted?.inProgress.filter(hit) ?? []
  const releases = sorted?.releases.filter(hit) ?? []
  const empty = !!sorted && !sorted.inProgress.length && !sorted.releases.length
  const canShowOlder = !!data && data.releases.length >= list!.count && list!.count < MAX_RELEASES && !query.trim()

  const row = (e: ReleaseEntry) => {
    const latest = e.kind === 'release' && e.release.tag === latestTag
    const going = entryState(e).mark !== 'tag'
    const state = releaseState(e)
    // That a release is out says nothing in a list of releases: only the latest, and what is not simply out, has a state.
    const said = going || (e.kind === 'release' && releaseMarks(e.release, false).length) ? state : latest ? { word: tr('releases.latest'), tone: state.tone } : null
    const line = entryLine(e, reads[readKey(path, e.key)]?.detail?.jobs ?? null, now)
    return (
      <ListRow
        key={e.key}
        title={entryTitle(e)}
        subtitle={line}
        subtitleLines={2}
        trailing={said ? <StateEnd label={said.word} tone={said.tone} /> : undefined}
        accessibilityLabel={[entryTitle(e), said?.word ?? state.word, line].filter(Boolean).join(', ')}
        onPress={() => router.push({ pathname: '/release', params: { path, key: e.key } })}
      />
    )
  }

  const body = () => {
    if (noForge) return <EmptyState title={tr('releases.noRemote')} />
    if (!data) {
      return list?.error
        ? <Banner tone="error" title={tr('m.builds.releasesFailed')} message={sayText(list.error, tr)} action={<Button label={tr('common.actions.retry')} size="sm" onPress={() => load(true)} />} />
        : <Status label={tr('links.reading', { forge: forgeName(provider) })} tone="busy" />
    }
    return (
      <>
        {list?.error ? <Banner tone="error" message={tr('links.couldNotRefresh', { error: sayText(list.error, tr) })} /> : null}
        {empty
          ? (
              <EmptyState
                title={tr('m.builds.noReleases')}
                body={tr(`releases.noneHint.${provider}`, { site })}
                action={web ? <Button label={tr('releases.new', { site })} onPress={() => openWeb(`${web}/new`)} /> : undefined}
              />
            )
          : <SearchField label={tr('releases.find')} value={query} onChangeText={setQuery} />}
        {!empty && !building.length && !releases.length
          ? <EmptyState title={tr('shell.menu.noMatches')} action={<Button label={tr('m.kit.clearSearch')} onPress={() => setQuery('')} />} />
          : null}
        {building.length ? <ListSection title={tr('releases.inProgress')}>{building.map(row)}</ListSection> : null}
        {releases.length ? <ListSection title={building.length ? tr('releases.title') : undefined}>{releases.map(row)}</ListSection> : null}
        {canShowOlder
          ? <Button label={tr('releases.showOlder')} variant="ghost" edge="start" loading={!!list?.loading && !list.quiet} onPress={() => void useReleases.getState().more(path)} />
          : null}
      </>
    )
  }

  return (
    <ScreenScroll refreshing={!!(list?.loading && !list.quiet && data)} onRefresh={noForge ? undefined : () => load(true)}>
      <Stack.Screen
        options={{
          title: tr('releases.title'),
          headerRight: web ? () => <IconButton icon={ExternalLink} label={tr('releases.onSite', { site })} onPress={() => openWeb(web)} /> : undefined,
        }}
      />
      {body()}
    </ScreenScroll>
  )
}
