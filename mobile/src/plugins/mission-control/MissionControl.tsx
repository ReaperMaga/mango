import { useCallback, useState } from 'react'
import { AppState, Pressable, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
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
import { groupChats, primary, projectLabels, sections, titles, type Section } from './board'
import { ChatRow } from './ChatRow'
import { reviewOrder } from './review'
import { ReviewSheet } from './ReviewSheet'

type Filter = typeof primary[number]
const tones = { waiting: 'waiting', finished: 'done', running: 'running', error: 'error' } as const
const badges: Record<Section, BadgeTone> = { ...tones, recent: 'neutral', idle: 'neutral', settled: 'neutral' }

// Poll running instances even before their first chat appears. Each pass reads revisions first.
async function syncBoard() {
  const { envs, instances } = useEnvs.getState()
  await Promise.all(placesOf(envs, instances).map(({ env, instance }) => syncEnv({ hostId: env.id, instance })))
}

export function MissionControl() {
  const s = useStyles()
  const t = useTheme()
  const now = useNow()
  const threads = useThreads(st => st.threads)
  const elsewhere = useThreads(st => st.elsewhere)
  const envs = useEnvs(st => st.envs)
  const status = useEnvs(st => st.status)
  const offline = useNetwork(st => st.online === false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter | null>(null)
  const [project, setProject] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [folds, setFolds] = useState<Partial<Record<Section, boolean>>>({ idle: true, settled: true })
  const [review, setReview] = useState<{ chat: Thread; pending: string[] } | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  useFocusEffect(useCallback(() => startPolling(syncBoard, LIVE_LIST_MS, {
    immediate: true,
    canRun: () => AppState.currentState === 'active' && useNetwork.getState().online !== false,
  }), []))

  const hosts = new Map(envs.map(env => [env.id, env]))
  const host = (path: string) => hosts.get(envOf(path)?.hostId ?? '')
  const place = (path: string) => placeOf(path, host(path) ?? null)
  const chats = Object.values(threads).filter(c => !c.archived && host(c.projectPath)
    && (!c.parentId || (elsewhere[c.id]?.status ?? c.status) === 'waiting'))
  const projects = groupByProject(chats)
  const labels = projectLabels(projects, place)
  const matches = filterChats(project ? chats.filter(c => c.projectPath === project) : chats, query)
  const groups = groupChats(matches, elsewhere)
  const startReview = (chat: Thread) => setReview({ chat, pending: reviewOrder(groups.finished.filter(c => !readOnlyChat(c)), chat.id).slice(1) })
  const finished = new Map(groups.finished.map(c => [c.id, c]))
  const pending = review?.pending.filter(id => finished.has(id)) ?? []
  const next = () => {
    const chat = pending.length ? finished.get(pending[0]!) : null
    setReview(chat ? { chat, pending: pending.slice(1) } : null)
  }
  const visible = sections.filter(key => (!filter || filter === key) && groups[key].length)
  const stale = envs.filter(e => ['error', 'reconnecting'].includes(status[e.id]?.state ?? ''))
  const clear = () => { setProject(null); setFilter(null); setQuery('') }
  const pick = (path: string | null) => { setProject(path); setPicking(false) }

  return (
    <ScreenScroll style={s.screen} refreshing={refreshing} onRefresh={async () => {
      setRefreshing(true)
      try { await refreshAll() } finally { setRefreshing(false) }
    }}>
      {offline ? <Banner title={OFFLINE.title} message={OFFLINE.message} />
        : stale.length ? <Banner message={`Showing saved chats for ${stale.map(e => e.name).join(', ')}. Pull down to retry.`} /> : null}
      <View style={s.controls}>
        <View style={s.line}>
          <Pressable onPress={() => setPicking(true)} accessibilityRole="button" accessibilityHint="Filter by project"
            style={({ pressed }) => [s.picker, pressed && s.active]}>
            <Folder size={17} color={t.colors.fgSubtle} />
            <Text variant="label" numberOfLines={2} style={s.project}>{project ? `${labels.get(project) ?? projectName(project)} · ${place(project)}` : 'All projects'}</Text>
            <ChevronDown size={16} color={t.colors.fgSubtle} />
          </Pressable>
          {!backend.real ? <Badge label="Simulated" style={s.simulated} dashed /> : null}
        </View>
        <SearchField value={query} onChangeText={setQuery} label="Search chats" />
        <View style={s.filters}>
          {primary.map(key => {
            const total = groups[key].length
            const selected = filter === key
            return (
              <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected }}
                accessibilityLabel={`${titles[key]}, ${total}`}
                onPress={() => { haptic('select'); setFilter(selected ? null : key) }}
                style={({ pressed }) => [s.filter, (pressed || selected) && s.active, selected && s.selected]}>
                <Text variant="headline" tone={total ? tones[key] : 'subtle'} tabular>{total}</Text>
                <Text variant="caption" tone={selected ? 'fg' : 'subtle'} style={s.center}>{titles[key]}</Text>
              </Pressable>
            )
          })}
        </View>
      </View>
      {visible.map(key => {
        const list = groups[key]
        const fixed = !!filter || !!query.trim()
        const folded = !fixed && !!folds[key]
        return (
          <ListSection key={key} title={titles[key]} folded={folded}
            onToggleFold={fixed ? undefined : () => setFolds({ ...folds, [key]: !folded })}
            aside={<Badge tone={badges[key]} label={String(list.length)} />}>
            {folded ? null : list.map((chat, i) => (
              <ChatRow key={chat.id} chat={chat} project={labels.get(chat.projectPath)!} place={place(chat.projectPath)} now={now} section={key} first={i === 0}
                onReview={key === 'finished' && !readOnlyChat(chat) ? startReview : undefined} />
            ))}
          </ListSection>
        )
      })}
      {!visible.length ? (project || filter || query.trim()
        ? <EmptyState icon={SearchX} title="No chats match" action={<Button label="Clear filters" onPress={clear} />} />
        : <EmptyState icon={Radar} title="No chats yet" body="Start a chat from Home or pull down to refresh your environments." />) : null}
      {review ? (
        <ReviewSheet chat={review.chat} remaining={pending.length} onNext={next} onClose={() => setReview(null)}
          project={labels.get(review.chat.projectPath) ?? projectName(review.chat.projectPath)} place={place(review.chat.projectPath)}
          offline={offline || stale.some(e => e.id === host(review.chat.projectPath)?.id)} />
      ) : null}
      <Sheet title="Project" visible={picking} onClose={() => setPicking(false)}>
        <ListSection>
          <ListRow title="All projects" accessory={project === null ? 'check' : 'none'} onPress={() => pick(null)} />
          {projects.map(({ path, chats }) => (
            <ListRow key={path} title={labels.get(path)!} subtitle={place(path)} detail={String(chats.length)}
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
  active: { backgroundColor: t.colors.bgActive },
  selected: { borderColor: t.colors.lineStrong },
}))
