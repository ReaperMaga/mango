import { useCallback, useEffect, useState } from 'react'
import { FlatList, Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Copy, Ellipsis, GitCommitHorizontal } from 'lucide-react-native'
import type { GitCommitDetail, GitCommitFile } from '~/types/ipc'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, ButtonRow, edge, icon, IconButton, ListRow, ListSection, Status, Text } from '@/ui'
import { backend } from '@/remote'
import { messageOf } from '@/screens/names'
import { onHistoryChanged, readCommitPage } from '@/screens/history/actions'
import { useCommitMenu } from '@/screens/history/CommitMenu'
import type { Place } from '@/screens/history/menu'
import { Refs } from '@/screens/history/Refs'
import { fileState, fullDateTime } from '@/screens/history/words'

/** One commit (the desktop's `GitLogCommit.vue`): its message, who and when, its parents, the files it changed, and its menu. */
export default function CommitScreen() {
  const tr = useT()
  const t = useTheme()
  const s = useStyles()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { path = '', hash = '' } = useLocalSearchParams<{ path: string; hash: string }>()
  const [page, setPage] = useState<{ detail: GitCommitDetail; at: Place } | null>(null)
  const detail = page?.detail ?? null
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { openMenu, copy, sheet, notice } = useCommitMenu(path)

  useEffect(() => {
    let alive = true
    const read = (again: boolean) => readCommitPage(backend, path, hash).then(
      (p) => { if (alive) setPage(p) },
      // What is on screen stays: a commit does not change, only its marks.
      (e) => { if (alive && !again) setError(messageOf(e)) },
    )
    setPage(null)
    setError('')
    void read(false)
    const off = onHistoryChanged((p) => { if (p === path) void read(true) })
    return () => { alive = false; off() }
  }, [path, hash, attempt])

  const row = useCallback(({ item }: { item: GitCommitFile }) => (
    <FileRow file={item} onPress={() => router.push({ pathname: '/commit-diff', params: { path, hash, file: item.path } })} />
  ), [path, hash, router])

  const header = (
    <Stack.Screen
      options={{
        title: detail ? tr('git.log.commitNamed', { commit: detail.shortHash }) : tr('git.log.commit'),
        headerRight: page
          ? () => <IconButton icon={Ellipsis} label={tr('git.log.moreActionsFor', { commit: page.detail.shortHash })} onPress={() => openMenu(page.detail, page.at)} />
          : undefined,
      }}
    />
  )
  if (!detail) {
    return (
      <View style={[s.screen, s.head]}>
        {header}
        {error
          ? <Banner tone="error" title={tr('git.commit.couldNotRead')} message={error} action={<Button label={tr('common.actions.retry')} size="sm" onPress={() => setAttempt(n => n + 1)} />} />
          : <Status label={tr('git.commit.reading')} tone="busy" />}
      </View>
    )
  }

  const added = detail.files.reduce((n, f) => n + (f.additions ?? 0), 0)
  const deleted = detail.files.reduce((n, f) => n + (f.deletions ?? 0), 0)
  const sameCommitter = detail.committer === detail.author && Math.abs(detail.commitTime - detail.time) < 60_000

  const top = (
    <>
      <View style={s.head}>
        <Text variant="headline" selectable accessibilityRole="header">{detail.subject || tr('git.noMessage')}</Text>
        {detail.refs.length ? <Refs refs={detail.refs} /> : null}
        {detail.body ? <Text variant="bodySm" tone="muted" selectable>{detail.body}</Text> : null}
        <View style={s.facts}>
          <Fact label={tr('git.log.author')} value={detail.author} more={fullDateTime(detail.time)} />
          {sameCommitter ? null : <Fact label={tr('git.commit.committer')} value={detail.committer} more={fullDateTime(detail.commitTime)} />}
          <Fact label={tr('git.log.commit')} value={detail.hash} mono />
        </View>
        <ButtonRow>
          <Button label={tr('git.commit.copyHash')} icon={Copy} onPress={() => void copy(detail.hash, 'hash')} />
          {detail.subject ? <Button label={tr('git.log.copySubject')} icon={Copy} onPress={() => void copy(detail.subject, 'subject')} /> : null}
        </ButtonRow>
      </View>
      <ListSection title={tr('git.commit.parents', undefined, detail.parents.length || 1)} line>
        {detail.parents.length
          ? detail.parents.map(p => (
              <ListRow
                key={p}
                title={p.slice(0, 7)}
                mono
                leading={<GitCommitHorizontal size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
                accessibilityLabel={tr('git.commit.goToParent', { commit: p.slice(0, 7) })}
                onPress={() => router.push({ pathname: '/commit', params: { path, hash: p } })}
              />
            ))
          : <ListRow title={tr('git.commit.first')} titleTone="subtle" />}
      </ListSection>
      <ListSection title={tr('git.commit.filesChanged', undefined, detail.files.length)} aside={<Counts added={added} deleted={deleted} />} line>
        {detail.files.length ? null : <Text variant="bodySm" tone="subtle" style={s.none}>{tr(detail.parents.length > 1 ? 'git.commit.emptyMerge' : 'git.commit.empty')}</Text>}
      </ListSection>
    </>
  )

  return (
    <View style={s.screen}>
      {header}
      <FlatList
        data={detail.files}
        keyExtractor={f => f.path}
        renderItem={row}
        ListHeaderComponent={top}
        contentContainerStyle={{ paddingBottom: (Platform.OS === 'ios' ? 0 : insets.bottom) + space[8] }}
        contentInsetAdjustmentBehavior="automatic"
        initialNumToRender={20}
        windowSize={11}
      />
      {notice}
      {sheet}
    </View>
  )
}

/** A name and what it is; `more` (when) under it. */
function Fact({ label, value, more, mono }: { label: string; value: string; more?: string; mono?: boolean }) {
  const s = useStyles()
  return (
    <View style={s.fact} accessible accessibilityLabel={[label, value, more].filter(Boolean).join(', ')}>
      <Text variant="caption" tone="subtle" style={s.label}>{label}</Text>
      <View style={s.value}>
        <Text variant={mono ? 'mono' : 'bodySm'} selectable numberOfLines={mono ? 1 : undefined} ellipsizeMode="middle">{value}</Text>
        {more ? <Text variant="caption" tone="subtle">{more}</Text> : null}
      </View>
    </View>
  )
}

function Counts({ added, deleted }: { added: number; deleted: number }) {
  const s = useStyles()
  return (
    <View style={s.counts}>
      {added ? <Text variant="caption" tabular style={s.add}>{`+${added}`}</Text> : null}
      {deleted ? <Text variant="caption" tabular style={s.del}>{`−${deleted}`}</Text> : null}
    </View>
  )
}

function FileRow({ file: f, onPress }: { file: GitCommitFile; onPress: () => void }) {
  const tr = useT()
  const s = useStyles()
  const cut = f.path.lastIndexOf('/')
  const name = f.path.slice(cut + 1)
  const folder = f.path.slice(0, Math.max(0, cut))
  const under = f.oldPath ? [folder, tr('git.renamedFrom', { path: f.oldPath })].filter(Boolean).join(' · ') : folder
  const binary = f.additions === null
  return (
    <ListRow
      title={name}
      titleTone={f.status === 'D' ? 'subtle' : 'fg'}
      subtitle={under || undefined}
      subtitleLines={f.oldPath ? 2 : 1}
      trailing={(
        <View style={s.end}>
          {binary ? <Text variant="caption" tone="subtle">{tr('git.commit.binary')}</Text> : <Counts added={f.additions ?? 0} deleted={f.deletions ?? 0} />}
          <Text variant="caption" tone="subtle" style={s.letter}>{f.status}</Text>
        </View>
      )}
      accessibilityLabel={[name, under, fileState(f, tr), binary ? tr('git.commit.binary') : [f.additions ? `+${f.additions}` : '', f.deletions ? `−${f.deletions}` : ''].filter(Boolean).join(' ')].filter(Boolean).join(', ')}
      onPress={onPress}
    />
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  head: { paddingHorizontal: edge.start, paddingTop: space[2], paddingBottom: space[4], gap: space[3] },
  facts: { gap: space[2] },
  fact: { flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
  label: { width: '24%' },
  value: { flex: 1, minWidth: 0 },
  none: { paddingHorizontal: edge.start, paddingVertical: space[2] },
  counts: { flexDirection: 'row', gap: space[1] },
  add: { color: t.colors.diffAddFg },
  del: { color: t.colors.diffDelFg },
  end: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  letter: { minWidth: space[3], textAlign: 'center' },
}))
