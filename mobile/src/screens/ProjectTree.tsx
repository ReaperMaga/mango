import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { ChevronDown, Ellipsis, Network, Plus } from 'lucide-react-native'
import { AGENTS, type Thread } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import type { SidebarFolds } from '~/utils/sidebar'
import { runHeader } from '~/utils/orchestratorView'
import { redactCredentials } from '~/utils/runRedaction'
import type { TreeLine } from '~/utils/treeLines'
import { useT, type Translate } from '@/i18n'
import { shortAgo } from '@/chat'
import { chatTitle } from '@/chat/texts'
import type { Env } from '@/remote/types'
import { envOf } from '@/remote/chatSync'
import { useEnvs } from '@/state/envs'
import { usePrefs } from '@/state/prefs'
import { useThreads } from '@/state/threads'
import { makeStyles, space, useTheme } from '@/theme'
import { Badge, DRAWN, FolderIcon, IconButton, ListRow, ListSection, RipenessDot, Sheet, Text, dotStatus, haptic, icon } from '@/ui'
import { placeOf } from './names'
import {
  activityWord, envTrouble, isOpen, pastCounts, projectRows, runText, shownChat, whereOf, type ChatList, type HomeProject, type Kids, type ProjectRow, type RowEnd,
} from './projectRows'
import { MoreRow, SwipeThread } from './ThreadSections'

/** A folder row: gray, its name, where it runs, and at its end what matters now beside a new chat. */
export function FolderRow({ name, path, env, end, expanded, opens, onPress, onMore, onNewChat }: {
  name: string
  path: string
  env: Env | null
  end?: RowEnd | null
  expanded?: boolean
  opens?: boolean
  onPress: () => void
  /** Its page and what else there is to do with it: the button beside "New chat", and a long press. */
  onMore?: () => void
  onNewChat: () => void
}) {
  const tr = useT()
  const s = useStyles()
  return (
    <ListRow
      title={name}
      strong
      titleEnd={whereOf(path, env)}
      leading={<FolderIcon />}
      accessory="none"
      expanded={expanded}
      opens={opens}
      trailing={(
        <>
          {end ? <View {...DRAWN} style={s.end}><Text variant="caption" tone={end.tone} numberOfLines={1}>{end.text}</Text></View> : null}
          <View style={s.buttons}>
            {onMore ? <IconButton icon={Ellipsis} label={tr('shell.sidebar.projectActions', { name })} onPress={onMore} /> : null}
            <IconButton icon={Plus} label={tr('shell.sidebar.newInProject', { name })} edge="end" onPress={onNewChat} />
          </View>
        </>
      )}
      accessibilityLabel={[name, placeOf(path, env), end?.text].filter(Boolean).join(', ')}
      onPress={onPress}
      onLongPress={onMore}
    />
  )
}

/** A run's title, short, without anything that looks like a secret. */
const runTitle = (run: Orchestration, tr: Translate) => redactCredentials(runHeader(run).title) || tr('orchestrator.name')

/** A project's Orchestrator run: one row that says how far it is. Its team's chats are on its own page. */
export function RunRow({ run, now, projectName, needsYou, level, lines, onPress }: {
  run: Orchestration
  now: number
  projectName?: string
  /** Among what waits for the person: with the dot every row there has. */
  needsYou?: boolean
  level?: number
  lines?: readonly TreeLine[]
  onPress: () => void
}) {
  const t = useTheme()
  const tr = useT()
  const threads = useThreads(st => st.threads)
  const elsewhere = useThreads(st => st.elsewhere)
  const { text, tone } = useMemo(() => runText(run, Object.values(threads), elsewhere, tr), [run, threads, elsewhere, tr])
  return (
    <ListRow
      title={runTitle(run, tr)}
      titleTone={needsYou ? 'fg' : 'muted'}
      strong={needsYou}
      subtitle={[text, projectName].filter(Boolean).join(' · ')}
      subtitleTone={tone}
      detail={run.status === 'running' || !run.updatedAt ? undefined : shortAgo(run.updatedAt, now)}
      leading={needsYou ? <RipenessDot status="waiting" /> : <Network size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
      accessory="none"
      level={level}
      lines={lines}
      onPress={onPress}
    />
  )
}

/** A sub-agent's chat, a fork or a called agent, under the chat it belongs to: its mark, its title and how it went. */
function SubRow({ chat, row, now, onOpen, onLongPress }: { chat: Thread; row: ProjectRow; now: number; onOpen: (id: string) => void; onLongPress: (id: string) => void }) {
  const tr = useT()
  const elsewhere = useThreads(st => st.elsewhere)
  const shown = shownChat(chat, elsewhere)
  const state: RowEnd = shown.status === 'running' || shown.status === 'queued'
    ? { text: tr('shell.chat.stateWorking'), tone: 'running' }
    : shown.status === 'waiting'
      ? { text: tr('shell.status.waiting'), tone: 'waiting' }
      : shown.status === 'error'
        ? { text: tr('shell.chat.stateFailed'), tone: 'error' }
        : { text: chat.messages.at(-1)?.outcome === 'stopped' ? tr('shell.chat.stateStopped') : shortAgo(chat.updatedAt, now), tone: 'subtle' }
  const title = chatTitle(chat.title)
  const what = chat.forkOf ? tr('shell.chat.fork') : chat.callOf ? `${tr('shell.chat.called')} (${AGENTS[chat.agent].name})` : chat.agentType ?? tr('shell.chat.subAgent')
  return (
    <ListRow
      title={title}
      titleTone="muted"
      detail={state.text}
      detailTone={state.tone}
      leading={<RipenessDot status={dotStatus(shown)} />}
      accessory="none"
      level={row.depth}
      lines={row.lines}
      opens={row.opens}
      accessibilityLabel={`${what}: ${title}, ${state.text}`}
      onPress={() => onOpen(chat.id)}
      // A sub-agent's chat belongs to the run that started it: there is nothing to do with it here.
      onLongPress={chat.parentId ? undefined : () => onLongPress(chat.id)}
    />
  )
}

export interface ProjectTreeProps {
  projects: readonly HomeProject[]
  /** What is under each chat (`kidsOf`). */
  kids: Kids
  now: number
  /** The preview says that its agents are simulated. */
  simulated?: boolean
  onOpen: (id: string) => void
  onLongPress: (id: string) => void
  onProject: (path: string) => void
  onRun: (run: Orchestration) => void
  onNewChat: (path: string) => void
}

/** Home's projects, as the desktop's sidebar has them: folders with their run and their chats on tree lines under them. */
export function ProjectTree({ projects, kids, now, simulated, onOpen, onLongPress, onProject, onRun, onNewChat }: ProjectTreeProps) {
  const t = useTheme()
  const tr = useT()
  const elsewhere = useThreads(st => st.elsewhere)
  const envs = useEnvs(st => st.envs)
  const status = useEnvs(st => st.status)
  const instances = useEnvs(st => st.instances)
  const folds = usePrefs(st => st.folds)
  const [more, setMore] = useState<Record<string, ReadonlySet<ChatList>>>({})
  const [subs, setSubs] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [menu, setMenu] = useState<{ path: string; open: boolean } | null>(null)

  const trees = useMemo(
    () => projects.map(p => ({ project: p, rows: projectRows(p, kids, elsewhere, { folds: folds[p.path] ?? {}, more: more[p.path] ?? NONE, subs }) })),
    [projects, kids, elsewhere, folds, more, subs],
  )
  const fold = (path: string, change: SidebarFolds) => usePrefs.getState().set('folds', { ...folds, [path]: { ...folds[path], ...change } })
  const toggleMore = (path: string, list: ChatList) => {
    const next = new Set(more[path])
    if (!next.delete(list)) next.add(list)
    setMore({ ...more, [path]: next })
  }
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }

  const draw = (p: HomeProject, row: ProjectRow) => {
    const place = { level: row.depth, lines: row.lines, opens: row.opens }
    switch (row.kind) {
      case 'project': {
        const open = isOpen(folds[p.path])
        return (
          <FolderRow
            key={row.key}
            name={p.name}
            path={p.path}
            env={envs.find(e => e.id === envOf(p.path)?.hostId) ?? null}
            end={(open ? null : activityWord(p.activity, tr)) ?? envTrouble(p.path, status, instances, tr)}
            expanded={open}
            opens={row.opens}
            onPress={() => { haptic('select'); fold(p.path, { open: !open }) }}
            onMore={() => { haptic('select'); setMenu({ path: p.path, open: true }) }}
            onNewChat={() => onNewChat(p.path)}
          />
        )
      }
      case 'run': return <RunRow key={row.key} run={row.run} now={now} level={row.depth} lines={row.lines} onPress={() => onRun(row.run)} />
      case 'chat': return <SwipeThread key={row.key} thread={row.chat} elsewhere={elsewhere[row.chat.id]} now={now} {...place} onOpen={onOpen} onLongPress={onLongPress} />
      case 'sub': return <SubRow key={row.key} chat={row.chat} row={row} now={now} onOpen={onOpen} onLongPress={onLongPress} />
      case 'subs': return (
        <ListRow
          key={row.key}
          title={tr('shell.sidebar.under', {}, row.count)}
          titleTone="muted"
          detail={!row.open && row.working ? tr('shell.sidebar.runningCount', { n: row.working }) : undefined}
          detailTone="running"
          leading={row.open ? <ChevronDown {...gray} /> : <Ellipsis {...gray} />}
          accessory="none"
          expanded={row.open}
          {...place}
          onPress={() => setSubs(new Map(subs).set(row.chat.id, !row.open))}
        />
      )
      case 'more': return <MoreRow key={row.key} rest={row.count} level={row.depth} lines={row.lines} onPress={() => toggleMore(p.path, row.list)} />
      case 'less': return <MoreRow key={row.key} level={row.depth} lines={row.lines} onPress={() => toggleMore(p.path, row.list)} />
      case 'fold': return (
        <ListRow
          key={row.key}
          title={tr(row.id === 'settled' ? 'shell.status.done' : 'shell.status.archived')}
          titleTone="muted"
          detail={String(row.count)}
          leading={<ChevronDown {...gray} />}
          accessory="none"
          expanded
          {...place}
          onPress={() => fold(p.path, { [row.id]: false })}
        />
      )
      case 'empty': return (
        <ListRow
          key={row.key}
          title={tr('shell.chat.new')}
          titleTone="muted"
          leading={<Plus {...gray} />}
          accessory="none"
          {...place}
          accessibilityLabel={tr('shell.sidebar.newInProject', { name: p.name })}
          onPress={() => onNewChat(p.path)}
        />
      )
    }
  }

  const shown = menu && projects.find(p => p.path === menu.path)
  const counts = shown ? pastCounts(shown) : { settled: 0, archived: 0 }
  const close = () => setMenu(m => m && { ...m, open: false })
  const past = (id: 'settled' | 'archived') => {
    if (!shown || !counts[id]) return null
    const on = isOpen(folds[shown.path]) && !!folds[shown.path]?.[id]
    return (
      <ListRow
        title={id === 'settled' ? tr(on ? 'shell.sidebar.hideSettled' : 'shell.sidebar.showSettled') : tr(on ? 'shell.sidebar.hideArchived' : 'shell.sidebar.showArchived')}
        detail={on ? undefined : String(counts[id])}
        accessory="none"
        onPress={() => { fold(shown.path, on ? { [id]: false } : { [id]: true, open: true }); close() }}
      />
    )
  }

  return (
    <>
      <ListSection title={tr('shell.titlebar.projects')} aside={simulated ? <Badge label={tr('shell.usage.simulated')} dashed /> : undefined}>
        {trees.flatMap(({ project, rows }) => rows.map(row => draw(project, row)))}
      </ListSection>
      {shown
        ? (
            <Sheet visible={menu.open} onClose={close} title={shown.name}>
              <ListSection>
                <ListRow title={tr('m.home.openProject')} accessory="none" onPress={() => { close(); onProject(shown.path) }} />
                <ListRow title={tr('shell.chat.new')} accessory="none" onPress={() => { close(); onNewChat(shown.path) }} />
              </ListSection>
              {counts.settled || counts.archived ? <ListSection>{past('settled')}{past('archived')}</ListSection> : null}
            </Sheet>
          )
        : null}
    </>
  )
}

const NONE: ReadonlySet<ChatList> = new Set()

const useStyles = makeStyles(() => ({
  // Never so long that the project's name goes.
  end: { flexShrink: 1, marginLeft: space[2] },
  // Two 44pt targets, side by side.
  buttons: { flexDirection: 'row' },
}))
