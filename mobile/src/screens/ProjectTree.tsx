import { useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { ChevronDown, CircleCheck, Ellipsis, Network, Plus, Undo2 } from 'lucide-react-native'
import type { SidebarFolds } from '~/utils/sidebar'
import { runHeader } from '~/utils/orchestratorView'
import { sliceRunTitle } from '~/utils/projectRun'
import { redactCredentials } from '~/utils/runRedaction'
import type { TreeLine } from '~/utils/treeLines'
import { useT, type Translate } from '@/i18n'
import { shortAgo } from '@/chat'
import type { Env } from '@/remote/types'
import { envOf } from '@/remote/chatSync'
import { useEnvs } from '@/state/envs'
import { usePrefs } from '@/state/prefs'
import { useThreads } from '@/state/threads'
import { useTeamRuns } from '@/state/teamRuns'
import { useSliceRuns } from '@/state/sliceRuns'
import { busyOf, doSlices, useAsked } from '@/slices/sync'
import { useUndo } from '@/state/undo'
import { makeStyles, space, useTheme } from '@/theme'
import { Badge, DRAWN, FolderIcon, IconButton, ListRow, ListSection, RipenessDot, Sheet, Text, haptic, icon } from '@/ui'
import { messageOf, placeOf } from './names'
import {
  activityWord, canPutAway, teamMark, comesBack, envTrouble, isOpen, isSlices, pastCounts, projectRows, runText, whereOf, type AnyRun, type ChatList, type HomeProject, type Kids, type ProjectRow, type RowEnd,
} from './projectRows'
import { FamilyRowView, MoreRow } from './ChatListRows'

/** A folder row: gray, its name, where it runs, and at its end what matters now beside a new chat. */
function FolderRow({ name, path, env, end, expanded, opens, onPress, onMore, onNewChat }: {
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
export const runTitle = (run: AnyRun, tr: Translate) =>
  (isSlices(run) ? sliceRunTitle(run) || tr('slices.untitled') : redactCredentials(runHeader(run).title) || tr('orchestrator.name'))

/** A project's Orchestrator run: one row that says how far it is. Its chats are on its own page. */
export function RunRow({ run, now, projectName, needsYou, level, lines, onPress }: {
  run: AnyRun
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
  const asked = useAsked(st => st[run.id])
  const team = useTeamRuns(st => st.runs[run.id])
  const slices = useSliceRuns(st => st.runs[run.id])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const mark = isSlices(run) ? null : teamMark(team, Object.values(threads), elsewhere)
  const away = isSlices(run) && canPutAway(slices, busyOf(run, asked))
  const action = away ? tr('slices.shell.putAway') : mark ? tr(mark.status === 'done' ? 'shell.chat.markSettled' : 'shell.chat.markWorking') : null
  const change = async () => {
    if (saving) return
    if (away && slices) {
      setSaving(true)
      setError('')
      try { await doSlices(run.projectPath, { kind: 'archive', team: slices, away: true }) }
      catch (e) { setError(messageOf(e)) }
      finally { setSaving(false) }
    } else if (mark) {
      const store = useThreads.getState()
      const current = teamMark(useTeamRuns.getState().runs[run.id], Object.values(store.threads), store.elsewhere)
      if (current?.status !== mark.status) return
      for (const chat of current.chats) store.setStatus(chat.id, current.status)
    }
  }
  const { text, tone } = useMemo(
    () => runText(run, Object.values(threads), elsewhere, tr, now, isSlices(run) ? busyOf(run, asked) : undefined),
    [run, threads, elsewhere, tr, now, asked],
  )
  return (
    <ListRow
      title={runTitle(run, tr)}
      titleTone={needsYou ? 'fg' : 'muted'}
      strong={needsYou}
      subtitle={error || [text, projectName].filter(Boolean).join(' · ')}
      subtitleTone={error ? 'error' : tone}
      subtitleLines={error ? 3 : 1}
      trailing={action ? <IconButton icon={mark?.status === 'working' ? Undo2 : CircleCheck} label={action} disabled={saving} edge="end" onPress={() => { void change() }} /> : null}
      detail={isSlices(run) || run.status === 'running' || !run.updatedAt ? undefined : shortAgo(run.updatedAt, now)}
      leading={needsYou ? <RipenessDot status="waiting" /> : <Network size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
      accessory="none"
      level={level}
      lines={lines}
      onPress={onPress}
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
  onRun: (run: AnyRun) => void
  onNewChat: (path: string) => void
}

/**
 * Home's projects, as the desktop's sidebar has them: folders with their run and their chats on tree lines under them.
 * The phone finds its projects by itself, so a closed one is remembered (`closedProjects`) until something brings it back.
 */
export function ProjectTree({ projects, kids, now, simulated, onOpen, onLongPress, onProject, onRun, onNewChat }: ProjectTreeProps) {
  const t = useTheme()
  const tr = useT()
  const elsewhere = useThreads(st => st.elsewhere)
  const envs = useEnvs(st => st.envs)
  const status = useEnvs(st => st.status)
  const instances = useEnvs(st => st.instances)
  const folds = usePrefs(st => st.folds)
  const closed = usePrefs(st => st.closedProjects)
  const [more, setMore] = useState<Record<string, ReadonlySet<ChatList>>>({})
  const [subs, setSubs] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [menu, setMenu] = useState<{ path: string; open: boolean } | null>(null)

  const back = useMemo(() => projects.filter(p => p.path in closed && comesBack(p, closed[p.path]!)).map(p => p.path), [projects, closed])
  // Back for good, not only while it needs the person.
  useEffect(() => { if (back.length) usePrefs.getState().reopenProjects(back) }, [back])
  const listed = useMemo(() => projects.filter(p => !(p.path in closed) || back.includes(p.path)), [projects, closed, back])
  const trees = useMemo(
    () => listed.map(p => ({ project: p, rows: projectRows(p, kids, elsewhere, { folds: folds[p.path] ?? {}, more: more[p.path] ?? NONE, subs }) })),
    [listed, kids, elsewhere, folds, more, subs],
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
        const open = isOpen(p, folds[p.path])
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
      case 'chat': case 'sub': case 'subs': return (
        <FamilyRowView
          key={row.key}
          row={row}
          elsewhere={elsewhere}
          now={now}
          {...place}
          onOpen={onOpen}
          onLongPress={onLongPress}
          onSubs={(id, open) => setSubs(new Map(subs).set(id, open))}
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
  const counts = shown ? pastCounts(shown, kids, elsewhere) : { settled: 0, archived: 0 }
  const close = () => setMenu(m => m && { ...m, open: false })
  const closeProject = (p: HomeProject) => {
    close()
    haptic('select')
    usePrefs.getState().closeProject(p.path)
    useUndo.getState().offer(tr('m.home.didClose', { name: p.name }), () => usePrefs.getState().reopenProjects([p.path]))
  }
  const past = (id: 'settled' | 'archived') => {
    if (!shown || !counts[id]) return null
    const on = isOpen(shown, folds[shown.path]) && !!folds[shown.path]?.[id]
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
      <ListSection title={tr('shell.titlebar.projects')} footer={listed.length ? undefined : tr('m.home.allClosed')} aside={simulated ? <Badge label={tr('shell.usage.simulated')} dashed /> : undefined}>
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
              <ListSection>
                <ListRow
                  title={tr('shell.titlebar.closeProject', { name: shown.name })}
                  subtitle={tr(shown.activity.waiting ? 'm.home.closeWaits' : 'm.home.closeHint')}
                  subtitleLines={3}
                  accessory="none"
                  disabled={shown.activity.waiting > 0}
                  onPress={() => closeProject(shown)}
                />
              </ListSection>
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
