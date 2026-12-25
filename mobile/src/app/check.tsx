import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, FlatList, Linking, Platform, Pressable, RefreshControl, Text as RNText, View } from 'react-native'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react-native'
import type { LogLine, LogSpan } from '~/utils/actionsLog'
import { forgeName, siteName } from '~/utils/forge'
import { ChatMissing } from '@/chat/ChatMissing'
import { firstErrorRow, logRows, parseSteps, type LogRow } from '@/chat/checkLog'
import { JOB_POLL_MS, isJobUrl, jobRunning, jobWantsMore, tookMs } from '@/chat/pulls'
import { runState } from '@/chat/runState'
import { formatDuration, useNow } from '@/chat/time'
import { formatLocale, useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { useLinks } from '@/state/links'
import { useThreads } from '@/state/threads'
import { makeStyles, space, useTheme, type Colors } from '@/theme'
import { Banner, Button, DRAWN, edge, height, EmptyState, icon, IconButton, line as rule, ListRow, Status, Text } from '@/ui'
import { useTextGrowth } from '@/ui/metrics'

/**
 * A GitHub Actions job's log (the desktop's `LinksCheckLog.vue`), laid out like GitHub's job page:
 * its steps in order, each opening to its log, where `##[group]` sections fold and errors stand out.
 * A GitLab CI job reads the same, its trace's sections as the steps (`gitlabItems.ts`). A failed step
 * opens by itself and the first error comes into view. While the job runs, and for two minutes after
 * (GitHub hands out the log once the job has finished; GitLab has it as it goes), it is read every 5s.
 * The log is untrusted text: it only ever becomes Text, with ANSI colours from the terminal palette.
 */
export default function CheckScreen() {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  // From a pull request: its chat names the project. From a release: the project's path itself.
  const { chat: chatId = '', path = '', url = '', name = '', workflow = '' } = useLocalSearchParams<{ chat: string; path: string; key: string; url: string; name: string; workflow: string }>()
  const chatProject = useThreads(st => (st.threads[chatId] ? st.rootOf(chatId)?.projectPath ?? null : null))
  const projectPath = path || chatProject
  const detail = useLinks(st => st.jobs[url])
  const job = detail?.job ?? null
  const valid = isJobUrl(url)
  const provider = job?.provider ?? (url.includes('/-/jobs/') ? 'gitlab' : 'github')
  const forge = forgeName(provider)
  const site = siteName(provider, (() => { try { return new URL(url).host } catch { return null } })())
  const now = useNow(1000)
  const [focused, setFocused] = useState(true)
  const [inFront, setInFront] = useState(AppState.currentState === 'active')
  const [stepChoice, setStepChoice] = useState<ReadonlyMap<number, boolean>>(new Map())
  const [groupChoice, setGroupChoice] = useState<ReadonlyMap<string, boolean>>(new Map())
  const list = useRef<FlatList<LogRow>>(null)
  const scrolled = useRef(false)

  const load = useCallback(() => {
    if (valid && projectPath) void useLinks.getState().loadJob(projectPath, url)
  }, [valid, projectPath, url])

  useFocusEffect(useCallback(() => {
    setFocused(true)
    // A finished job's log never changes (a re-run is another job), so what was read stays good.
    const had = useLinks.getState().jobs[url]?.job
    if (!(had?.logReady && !jobRunning(had.state))) load()
    return () => setFocused(false)
  }, [load, url]))

  useEffect(() => {
    const sub = AppState.addEventListener('change', next => setInFront(next === 'active'))
    return () => sub.remove()
  }, [])

  useEffect(() => {
    if (!focused || !inFront || !detail || detail.loading || !jobWantsMore(detail.job)) return
    const id = setTimeout(load, detail.error ? JOB_POLL_MS * 3 : JOB_POLL_MS)
    return () => clearTimeout(id)
  }, [focused, inFront, detail, load])

  const parsed = useMemo(() => parseSteps(job?.steps ?? []), [job?.steps])
  const rows = useMemo(() => logRows(job?.steps ?? [], parsed, stepChoice, groupChoice), [job?.steps, parsed, stepChoice, groupChoice])

  // The first error, in view once the log arrives.
  useEffect(() => {
    if (!job?.logReady || scrolled.current) return
    scrolled.current = true
    const i = firstErrorRow(rows)
    if (i > 0) requestAnimationFrame(() => list.current?.scrollToIndex({ index: i, viewPosition: 0.4, animated: false }))
  }, [job?.logReady, rows])

  const toggleStep = useCallback((n: number, open: boolean) => {
    setStepChoice(m => new Map(m).set(n, !open))
  }, [])
  const toggleGroup = useCallback((g: string, open: boolean) => {
    setGroupChoice(m => new Map(m).set(g, !open))
  }, [])

  const title = job?.name || name || tr('links.item.checkList')
  const header = (
    <Stack.Screen
      options={{
        // The job's own name is the headline below, in full.
        title: job?.workflow || workflow || tr('links.item.checkList'),
        headerRight: valid
          ? () => <IconButton icon={ExternalLink} label={tr('links.openOn', { site })} onPress={() => { Linking.openURL(url).catch(() => {}) }} />
          : undefined,
      }}
    />
  )

  if (!valid || !projectPath) {
    return (
      <View style={s.screen}>
        {header}
        {valid ? <ChatMissing onBack={() => router.back()} /> : <EmptyState title={tr('m.github.noLog')} body={tr('m.github.noLogHint')} />}
      </View>
    )
  }

  const state = job ? runState(job.state) : null
  const took = job ? tookMs(job.startedAt, job.completedAt, now) : null
  const note = !job ? null : jobRunning(job.state) ? tr(provider === 'gitlab' ? 'm.github.logGrows' : 'links.log.running') : job.logError && sayText(job.logError, tr)

  const top = (
    <View style={s.top}>
      <View style={s.head}>
        <Text variant="headline" selectable>{title}</Text>
        {state
          ? (
              <View style={s.stateRow}>
                <Status label={state.word} tone={state.tone} />
                {took !== null ? <Text variant="caption" tone="subtle" tabular>{formatDuration(took)}</Text> : null}
              </View>
            )
          : null}
        {note ? <Text variant="bodySm" tone="muted">{note}</Text> : null}
      </View>
      {detail?.error
        ? (
            <Banner
              tone="error"
              message={job ? tr('links.couldNotRefresh', { error: sayText(detail.error, tr) }) : sayText(detail.error, tr)}
              action={<Button label={tr('common.actions.retry')} size="sm" loading={detail.loading} onPress={load} />}
              style={s.banner}
            />
          )
        : null}
      {!job && !detail?.error ? <Status label={tr('links.reading', { forge })} tone="busy" style={s.banner} /> : null}
    </View>
  )

  return (
    <View style={s.screen}>
      {header}
      <FlatList
        ref={list}
        data={rows}
        keyExtractor={r => r.key}
        renderItem={({ item }) => <Row row={item} forge={forge} now={item.kind === 'step' ? now : 0} onToggleStep={toggleStep} onToggleGroup={toggleGroup} />}
        ListHeaderComponent={top}
        ListFooterComponent={job?.logTruncated
          ? <Text variant="caption" tone="subtle" style={s.foot}>{tr('links.log.truncated', { forge })}</Text>
          : undefined}
        contentContainerStyle={{ paddingBottom: (Platform.OS === 'ios' ? 0 : insets.bottom) + space[8] }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={!!(detail?.loading && job)} onRefresh={load} tintColor={t.colors.fgSubtle} colors={[t.colors.accent]} />}
        initialNumToRender={40}
        maxToRenderPerBatch={60}
        windowSize={11}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false })
          setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.4, animated: false }), 60)
        }}
      />
    </View>
  )
}

const ANSI: Record<string, keyof Colors> = {
  black: 'termBrightBlack',
  gray: 'termBrightBlack',
  red: 'termRed',
  green: 'termGreen',
  yellow: 'termYellow',
  blue: 'termBlue',
  magenta: 'termMagenta',
  cyan: 'termCyan',
  white: 'fg',
}

const Row = memo(function Row({ row, now, forge, onToggleStep, onToggleGroup }: {
  row: LogRow
  /** Only a step counts time. */
  now: number
  forge: string
  onToggleStep: (n: number, open: boolean) => void
  onToggleGroup: (g: string, open: boolean) => void
}) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const gray = { strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  switch (row.kind) {
    case 'step': {
      const st = row.step
      const { word, tone } = runState(st.state)
      const Chev = row.open ? ChevronDown : ChevronRight
      const ms = st.state !== 'skipped' ? tookMs(st.startedAt, st.completedAt, now) : null
      const took = ms !== null ? formatDuration(ms) : undefined
      return (
        <ListRow
          title={st.name}
          leading={row.hasLog ? <Chev size={icon.size} {...gray} /> : <View />}
          trailing={<View {...(row.hasLog ? DRAWN : null)}><Status label={word} tone={tone} /></View>}
          detail={took}
          accessory="none"
          accessibilityLabel={[`${word}: ${st.name}`, took].filter(Boolean).join(', ')}
          expanded={row.hasLog ? row.open : undefined}
          opens={false}
          onPress={row.hasLog ? () => onToggleStep(st.number, row.open) : undefined}
        />
      )
    }
    case 'start':
      return <View style={[s.well, s.wellStart]} />
    case 'end':
      return <View style={[s.well, s.wellEnd]} />
    case 'omitted':
      return (
        <View style={[s.well, s.omitted]}>
          <Text variant="caption" tone="subtle">{tr('links.log.omitted', { lines: row.count.toLocaleString(formatLocale()), forge }, row.count)}</Text>
        </View>
      )
    case 'group': {
      const Chev = row.open ? ChevronDown : ChevronRight
      return (
        <Pressable
          onPress={() => onToggleGroup(row.group, row.open)}
          accessibilityRole="button"
          accessibilityState={{ expanded: row.open }}
          style={({ pressed }) => [s.well, s.line, s.group, pressed && s.pressed]}
        >
          <LineNumber n={row.head.n} gutter={row.gutter} />
          <View style={s.fold}><Chev size={icon.small} {...gray} /></View>
          <Text variant="mono" style={s.t}><Spans spans={row.head.spans} /></Text>
        </Pressable>
      )
    }
    case 'line':
      return <Line line={row.line} inner={row.inner} gutter={row.gutter} />
  }
})

/** A mono digit is this wide for its size. */
const GLYPH = 0.62

function LineNumber({ n, gutter }: { n: number; gutter: number }) {
  const t = useTheme()
  const s = useStyles()
  return <Text variant="mono" tone="subtle" tabular style={[s.n, { width: (gutter + 1) * GLYPH * t.type.mono.fontSize * useTextGrowth() }]} {...DRAWN}>{n}</Text>
}

function Line({ line, inner, gutter }: { line: LogLine; inner: boolean; gutter: number }) {
  const s = useStyles()
  const level = line.level
  const ink = level === 'warning' ? 'waiting' : level === 'debug' ? 'subtle' : level ? 'fg' : 'muted'
  return (
    <View style={[s.well, s.line, level === 'error' && s.error]}>
      <LineNumber n={line.n} gutter={gutter} />
      <Text variant="mono" tone={ink} selectable style={[s.t, inner && s.inner]}><Spans spans={line.spans} /></Text>
    </View>
  )
}

/** The log's own colors, from the terminal's palette. */
function Spans({ spans }: { spans: LogSpan[] }) {
  const t = useTheme()
  return (
    <>
      {spans.map((sp, i) => (
        <RNText
          key={i}
          style={[
            sp.fg ? { color: t.colors[ANSI[sp.fg] ?? 'fgMuted'] } : null,
            sp.bold && t.fonts.monoStrong,
            sp.dim && { color: t.colors.fgSubtle },
            sp.italic && { fontStyle: 'italic' },
            sp.underline && { textDecorationLine: 'underline' },
          ]}
        >
          {sp.text}
        </RNText>
      ))}
    </>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  top: { gap: space[3], paddingTop: space[2], paddingBottom: space[2] },
  head: { gap: space[1], paddingHorizontal: edge.start },
  banner: { marginHorizontal: edge.start },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  foot: { paddingHorizontal: edge.start, paddingTop: space[3] },

  // The box around a step's log is drawn row by row, since only the rows on screen are.
  well: { marginHorizontal: edge.start, backgroundColor: t.colors.bgInset, borderColor: t.colors.lineSoft, borderLeftWidth: rule.box, borderRightWidth: rule.box },
  wellStart: { height: space[2], borderTopWidth: rule.box, borderTopLeftRadius: t.radius.sm, borderTopRightRadius: t.radius.sm },
  wellEnd: { height: space[2], borderBottomWidth: rule.box, borderBottomLeftRadius: t.radius.sm, borderBottomRightRadius: t.radius.sm, marginBottom: space[2] },
  omitted: { paddingHorizontal: space[2], paddingBottom: space[1] },
  line: { flexDirection: 'row', alignItems: 'flex-start', paddingRight: space[2] },
  // As high as a finger needs, its first line level with its number.
  group: { paddingVertical: (height.row - t.type.mono.lineHeight) / 2 },
  pressed: { backgroundColor: t.colors.bgHover },
  error: { backgroundColor: t.colors.diffDelBg },
  n: { textAlign: 'right', marginRight: space[2] },
  t: { flex: 1, minWidth: 0 },
  inner: { paddingLeft: icon.small + space[1] },
  fold: { height: t.type.mono.lineHeight, justifyContent: 'center', marginRight: space[1] },
}))
