import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated } from 'react-native'
import { Archive, Check, ChevronDown, ChevronRight, Ellipsis, Undo2 } from 'lucide-react-native'
import { hasUnreadResult, type Thread } from '~/types/chat'
import { sidebarShown } from '~/utils/sidebar'
import type { TreeLine } from '~/utils/treeLines'
import { useT } from '@/i18n'
import type { ElsewhereRun } from '@/state/threadModel'
import { usePrefs } from '@/state/prefs'
import { useThreads } from '@/state/threads'
import { markOf, stillMarked } from '@/state/threadModel'
import { useUndo } from '@/state/undo'
import { easeOut, motion, useReducedMotion, useTheme } from '@/theme'
import { Badge, ListRow, ListSection, SwipeRow, haptic, icon, type SwipeAction } from '@/ui'
import { ThreadRow } from '@/chat'
import { chatTitle } from '@/chat/texts'
import { chatSections, movedChats, sectionOfEach, type SectionKey } from './homeGroups'
import { projectName } from './names'
import { PAST_CHATS } from './projectRows'
import { SWIPE_LABELS, swipeActions, undoMessage, type SwipeActionId } from './swipeActions'

const ICONS: Record<SwipeActionId, SwipeAction['icon']> = { settle: Check, unsettle: Undo2, archive: Archive }

export interface SwipeThreadProps {
  thread: Thread
  elsewhere?: ElsewhereRun | null
  now: number
  projectName?: string
  /** Its place in a tree (`ThreadRow`). */
  level?: number
  lines?: readonly TreeLine[]
  opens?: boolean
  onOpen: (id: string) => void
  /** A long press: the chat's own sheet. Also where an archive swipe goes when Settings asks before archiving. */
  onLongPress?: (id: string) => void
}

/** A chat's row that slides to settle, reopen or archive it, with a way to take that back. */
export function SwipeThread({ thread, elsewhere, onOpen, onLongPress, ...row }: SwipeThreadProps) {
  const tr = useT()
  const run = (id: SwipeActionId) => {
    const store = useThreads.getState()
    // Settings > Confirmations asks first: the chat's sheet does the asking.
    if (id === 'archive' && usePrefs.getState().confirmArchive && onLongPress) { haptic('warning'); onLongPress(thread.id); return }
    const was = store.byId(thread.id)
    if (!was) return
    const before = markOf(was)
    if (id === 'archive') store.archive(thread.id)
    else store.setStatus(thread.id, id === 'settle' ? 'done' : 'working')
    const now = useThreads.getState().byId(thread.id)
    // A chat that would not move (a run started meanwhile) has nothing to take back.
    if (!now || stillMarked(now, before)) return
    haptic('success')
    const after = markOf(now)
    useUndo.getState().offer(undoMessage(id, chatTitle(thread.title), tr), () => useThreads.getState().restoreMark(thread.id, before, after))
  }
  const ids = swipeActions(thread, !!elsewhere)
  return (
    <SwipeRow actions={ids.map(id => ({ key: id, label: tr(SWIPE_LABELS[id]), icon: ICONS[id], tone: id === 'settle' ? 'done' : 'neutral', onPress: () => run(id) }))}>
      <ThreadRow
        {...row}
        thread={thread}
        elsewhere={elsewhere}
        onPress={() => onOpen(thread.id)}
        onLongPress={onLongPress ? () => onLongPress(thread.id) : undefined}
        a11yActions={ids.map(id => ({ id, label: tr(SWIPE_LABELS[id]) }))}
        onA11yAction={id => run(id as SwipeActionId)}
      />
    </SwipeRow>
  )
}

/** "12 more" and "Show fewer", at the end of a list or of a level of a tree. */
export function MoreRow({ rest, onPress, level, lines }: { /** How many are left out; none: they all show. */ rest?: number; onPress: () => void; level?: number; lines?: readonly TreeLine[] }) {
  const t = useTheme()
  const tr = useT()
  return (
    <ListRow
      title={rest ? tr('shell.sidebar.more', { n: rest }) : tr('shell.sidebar.fewer')}
      titleTone="muted"
      leading={<Ellipsis size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
      accessory="none"
      level={level}
      lines={lines}
      onPress={onPress}
    />
  )
}

/** A row that has just changed group comes in with a short slide and fade, so the move can be followed. */
function Arrives({ on, children }: { on: boolean; children: ReactNode }) {
  const reduced = useReducedMotion()
  const v = useRef(new Animated.Value(on && !reduced ? 0 : 1)).current
  useEffect(() => {
    if (on && !reduced) Animated.timing(v, { toValue: 1, duration: motion.med, easing: easeOut, useNativeDriver: true }).start()
    // Only the first render of a row is an arrival.
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) }] }}>{children}</Animated.View>
}

/** "Settled" and "Archived": a row that shows and hides what is put away under it, with how many there are. */
function PastRow({ title, count, open, onPress }: { title: string; count: number; open: boolean; onPress?: () => void }) {
  const t = useTheme()
  const Fold = open ? ChevronDown : ChevronRight
  return (
    <ListRow
      title={title}
      titleTone="muted"
      detail={String(count)}
      leading={<Fold size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
      accessory="none"
      expanded={open}
      opens={false}
      onPress={onPress}
    />
  )
}

export interface ThreadSectionsProps {
  /** Not archived chats, any order. */
  chats: readonly Thread[]
  /** The archived ones, where they are listed too (a project's page): folded away under Settled. */
  archived?: readonly Thread[]
  /** Runs other computers have going, by chat id. */
  elsewhere: Record<string, ElsewhereRun | null | undefined>
  now: number
  /** Name the project on each row (Home mixes projects; a project does not need to). */
  withProject?: boolean
  onOpen: (id: string) => void
  /** A long press: the chat's own sheet. Also where an archive swipe goes when Settings asks before archiving. */
  onLongPress?: (id: string) => void
  /** The list is a search result: every match shows, none folded or cut short. */
  searching?: boolean
  /** Rows that need the person too and are no chats (Orchestrator runs): first under Needs you. */
  needsToo?: readonly ReactNode[]
}

/**
 * Chats by status, under the desktop's headings: Needs you, Open (the first five, and every one with something going
 * on), and Settled and Archived behind one row each. A group with nothing in it is not drawn. A row slides to settle or archive its chat,
 * and a chat that changes group arrives in its new one with a short motion.
 */
export function ThreadSections({ chats, archived = [], elsewhere, now, withProject, onOpen, onLongPress, searching = false, needsToo = [] }: ThreadSectionsProps) {
  const tr = useT()
  const [archivedOpen, setArchivedOpen] = useState(false)
  const settledFolded = usePrefs(st => st.foldedSections.settled) && !searching
  const [all, setAll] = useState<Partial<Record<SectionKey, boolean>>>({})
  const sections = chatSections(chats, id => elsewhere[id], withProject)

  // Which chats moved to another group since the last render: they arrive, the rest stay put.
  const placed = sectionOfEach(sections)
  const before = useRef<Record<string, SectionKey>>(placed)
  const moved = movedChats(before.current, placed)
  useEffect(() => { before.current = placed })

  const rows = (list: readonly Thread[]) => list.map(th => (
    <Arrives key={th.id} on={moved.has(th.id)}>
      <SwipeThread
        thread={th}
        elsewhere={elsewhere[th.id]}
        projectName={withProject ? projectName(th.projectPath) : undefined}
        now={now}
        onOpen={onOpen}
        onLongPress={onLongPress}
      />
    </Arrives>
  ))
  /** The first of a long list, then how many more. */
  const some = (key: SectionKey, alive: (c: Thread) => boolean, limit?: number) => {
    const few = searching ? { shown: sections[key], rest: 0 } : sidebarShown(sections[key], alive, limit)
    return (
      <>
        {rows(all[key] ? sections[key] : few.shown)}
        {few.rest ? <MoreRow rest={all[key] ? undefined : few.rest} onPress={() => setAll({ ...all, [key]: !all[key] })} /> : null}
      </>
    )
  }
  const lively = (c: Thread) => c.status === 'running' || c.status === 'queued' || !!elsewhere[c.id] || hasUnreadResult(c) || (!c.seen && c.status === 'error')
  const needs = needsToo.length + sections.needs.length

  return (
    <>
      {needs
        ? (
            <ListSection title={tr('shell.status.waiting')} tint aside={<Badge label={String(needs)} />}>
              {needsToo}
              {rows(sections.needs)}
            </ListSection>
          )
        : null}
      {sections.open.length
        ? <ListSection title={tr('shell.status.working')} aside={<Badge label={String(sections.open.length)} />}>{some('open', lively)}</ListSection>
        : null}
      {sections.settled.length || archived.length
        ? (
            <ListSection>
              {sections.settled.length
                ? (
                    <PastRow
                      title={tr('shell.status.done')}
                      count={sections.settled.length}
                      open={!settledFolded}
                      onPress={searching ? undefined : () => usePrefs.getState().set('foldedSections', { settled: !settledFolded })}
                    />
                  )
                : null}
              {settledFolded || !sections.settled.length ? null : some('settled', () => false, PAST_CHATS)}
              {archived.length ? <PastRow title={tr('shell.status.archived')} count={archived.length} open={archivedOpen} onPress={() => setArchivedOpen(!archivedOpen)} /> : null}
              {archivedOpen ? rows(archived) : null}
            </ListSection>
          )
        : null}
    </>
  )
}
