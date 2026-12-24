import { Archive, Check, ChevronDown, Ellipsis, Undo2 } from 'lucide-react-native'
import { AGENTS, type Thread } from '~/types/chat'
import { treeLines, type TreeLine } from '~/utils/treeLines'
import { shortAgo, ThreadRow } from '@/chat'
import { chatTitle } from '@/chat/texts'
import { useT } from '@/i18n'
import { usePrefs } from '@/state/prefs'
import { markOf, stillMarked, type ElsewhereRun } from '@/state/threadModel'
import { useThreads } from '@/state/threads'
import { useUndo } from '@/state/undo'
import { useTheme } from '@/theme'
import { ListRow, RipenessDot, SwipeRow, dotStatus, haptic, icon, type SwipeAction } from '@/ui'
import { shownChat, type FamilyRow, type RowEnd } from './projectRows'
import { SWIPE_LABELS, swipeActions, undoMessage, type SwipeActionId } from './swipeActions'

/** The rows of a list of chats, on Home's tree and on a project's page: a chat, what is under it, and "N more". */

const ICONS: Record<SwipeActionId, SwipeAction['icon']> = { settle: Check, unsettle: Undo2, archive: Archive }

/** Where a row stands in a tree, with its lines, and whether something hangs under it (`ListRow`). */
export interface TreePlace {
  level?: number
  lines?: readonly TreeLine[]
  opens?: boolean
}

export interface SwipeThreadProps extends TreePlace {
  thread: Thread
  elsewhere?: ElsewhereRun | null
  now: number
  projectName?: string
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
export function MoreRow({ rest, onPress, ...place }: TreePlace & { /** How many are left out; none: they all show. */ rest?: number; onPress: () => void }) {
  const t = useTheme()
  const tr = useT()
  return (
    <ListRow
      title={rest ? tr('shell.sidebar.more', { n: rest }) : tr('shell.sidebar.fewer')}
      titleTone="muted"
      leading={<Ellipsis size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
      accessory="none"
      {...place}
      onPress={onPress}
    />
  )
}

/** A sub-agent's chat, a fork or a called agent, under the chat it belongs to: its mark, its title and how it went. */
function SubRow({ chat, now, onOpen, onLongPress, ...place }: TreePlace & { chat: Thread; now: number; onOpen: (id: string) => void; onLongPress?: (id: string) => void }) {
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
      {...place}
      accessibilityLabel={`${what}: ${title}, ${state.text}`}
      onPress={() => onOpen(chat.id)}
      // A sub-agent's chat belongs to the run that started it: there is nothing to do with it here.
      onLongPress={chat.parentId || !onLongPress ? undefined : () => onLongPress(chat.id)}
    />
  )
}

export interface FamilyRowViewProps extends TreePlace {
  row: FamilyRow
  elsewhere: Record<string, ElsewhereRun | null | undefined>
  now: number
  projectName?: string
  onOpen: (id: string) => void
  onLongPress?: (id: string) => void
  /** Show or fold what is under a chat. */
  onSubs: (chatId: string, open: boolean) => void
}

/** One row of a chat and what hangs under it (`familyRows`). */
export function FamilyRowView({ row, elsewhere, now, projectName, onOpen, onLongPress, onSubs, ...place }: FamilyRowViewProps) {
  const t = useTheme()
  const tr = useT()
  const does = { now, onOpen, onLongPress }
  if (row.kind === 'chat') return <SwipeThread thread={row.chat} elsewhere={elsewhere[row.chat.id]} projectName={projectName} {...place} {...does} />
  if (row.kind === 'sub') return <SubRow chat={row.chat} {...place} {...does} />
  const Mark = row.open ? ChevronDown : Ellipsis
  return (
    <ListRow
      title={tr('shell.sidebar.under', {}, row.count)}
      titleTone="muted"
      detail={!row.open && row.working ? tr('shell.sidebar.runningCount', { n: row.working }) : undefined}
      detailTone="running"
      leading={<Mark size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
      accessory="none"
      expanded={row.open}
      {...place}
      onPress={() => onSubs(row.chat.id, !row.open)}
    />
  )
}

/** Rows with their tree's lines, for a list of its own. */
export function inTree(rows: readonly FamilyRow[]): Array<{ row: FamilyRow; place: TreePlace }> {
  const lines = treeLines(rows.map(r => r.depth))
  return rows.map((row, i) => ({ row, place: { level: row.depth, lines: lines[i]!, opens: (rows[i + 1]?.depth ?? 0) > row.depth } }))
}
