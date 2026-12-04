import { useMemo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { ChevronRight, FolderGit2 } from 'lucide-react-native'
import { AGENTS, displayStatus, hasUnreadResult, waitingFor, type Thread } from '~/types/chat'
import type { ElsewhereRun } from '@/state/threadModel'
import { makeStyles, space, touch, useTheme } from '@/theme'
import { RipenessDot, Text, dotStatus, type TextTone } from '@/ui'
import { elsewhereSubtitle } from './elsewhere'
import { footprintLabel, replyFootprint } from './changes'
import { workingActivity } from './ChatWorking'
import { threadPreview } from './preview'
import { shortAgo } from './time'

/**
 * The second line of a thread row: its status in words, as the desktop sidebar writes it. Under a
 * section header that already names the status (`inSection`), an in-progress or settled chat says
 * only its agent: the header says the rest.
 */
export function threadSubtitle(t: Thread, elsewhere?: ElsewhereRun | null, inSection = false): string {
  if (elsewhere && displayStatus(t) === 'working') return elsewhereSubtitle(elsewhere)
  const agent = t.simulated ? `${AGENTS[t.agent].name} · simulated` : AGENTS[t.agent].name
  switch (displayStatus(t)) {
    case 'waiting': return `Needs your ${waitingFor(t)}`
    case 'working': return t.status === 'queued' ? 'Starting…' : t.status === 'running' ? 'Working…' : inSection ? agent : `Working · ${agent}`
    case 'error': return 'Failed'
    case 'done': return inSection ? agent : `Settled · ${agent}`
    case 'archived': return `Archived · ${agent}`
  }
}

const subTone: Record<ReturnType<typeof displayStatus>, TextTone> = {
  waiting: 'waiting',
  working: 'subtle',
  error: 'error',
  done: 'faint',
  archived: 'faint',
}

export interface ThreadRowProps {
  thread: Thread
  /** Shown after the status when the list mixes projects. */
  projectName?: string
  /** For the relative time; pass `useNow()` from the list so every row ticks together. */
  now?: number
  /** Another computer has a run going in this chat (the phone only watches). */
  elsewhere?: ElsewhereRun | null
  /** The chat on screen beside the list (iPad): Active Wash and primary ink. */
  current?: boolean
  onPress?: () => void
  onLongPress?: () => void
  /** The disclosure chevron of a row that opens a screen; on by default. */
  chevron?: boolean
  /** A section header above the row already names its status: the line does not repeat it. */
  inSection?: boolean
  /**
   * A line under the status: what a running chat is doing right now, else the last thing said in it;
   * and, at the end of the status line, the lines its latest reply changed.
   */
  preview?: boolean
  /** The chat is Unsettled: its dot is a deeper orange than a working chat's. */
  deep?: boolean
  /** What a swipe on the row does, named for screen readers, who get it as the row's actions. */
  a11yActions?: readonly { id: string; label: string }[]
  onA11yAction?: (id: string) => void
}

/**
 * A chat in a list, ported from the desktop sidebar's thread row: the ripeness dot, the title over
 * a one-line status, the time at the right. A result nobody has looked at rings the dot and lifts
 * the title to primary ink at medium weight.
 */
export function ThreadRow({ thread, projectName, now = Date.now(), current = false, elsewhere = null, onPress, onLongPress, chevron = true, inSection = false, preview = false, deep = false, a11yActions, onA11yAction }: ThreadRowProps) {
  const t = useTheme()
  const s = useStyles()
  const status = displayStatus(thread)
  const unseen = hasUnreadResult(thread) || (!thread.archived && !thread.seen && thread.status === 'waiting')
  const sub = threadSubtitle(thread, elsewhere, inSection)
  // A run going here says what it is doing; one on another computer already has its own status line.
  const live = preview && !elsewhere && (thread.status === 'running' || thread.status === 'queued')
  const said = useMemo(() => (preview && !live ? threadPreview(thread) : ''), [preview, live, thread.messages])
  const doing = live ? workingActivity(thread) : ''
  const footprint = useMemo(() => (preview ? replyFootprint(thread) : null), [preview, thread.messages])
  const wt = thread.worktree ? (thread.branch ?? thread.worktree.split(/[\\/]/).pop() ?? '') : ''

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={`${thread.title}. ${sub}${projectName ? `, ${projectName}` : ''}${footprint ? `, ${footprintLabel(footprint)}` : ''}. ${shortAgo(thread.updatedAt, now)}`}
      accessibilityState={{ selected: current || undefined }}
      accessibilityActions={a11yActions?.map(a => ({ name: a.id, label: a.label }))}
      onAccessibilityAction={onA11yAction ? e => onA11yAction(e.nativeEvent.actionName) : undefined}
      style={({ pressed }) => [s.row, current && s.current, pressed && s.pressed]}
    >
      <View style={s.dot}><RipenessDot status={elsewhere && status === 'working' ? elsewhere.status : dotStatus(thread)} unseen={unseen} deep={deep} size={14} /></View>
      <View style={s.text}>
        <View style={s.line}>
          <Text
            variant="bodySm"
            numberOfLines={1}
            style={[s.title, (unseen || current) && s.titleOn, thread.archived && s.titleArchived]}
          >
            {thread.title}
          </Text>
          <Text variant="micro" tone="faint" tabular style={s.time}>{shortAgo(thread.updatedAt, now)}</Text>
        </View>
        <View style={s.line}>
          <Text variant="caption" tone={elsewhere?.status === 'waiting' && status === 'working' ? 'waiting' : subTone[status]} numberOfLines={1} style={s.sub}>
            {sub}{projectName ? <Text variant="caption" tone="faint">{`  ·  ${projectName}`}</Text> : null}
          </Text>
          {footprint
            ? (
                <Text variant="micro" tone="faint" tabular numberOfLines={1} style={s.footprint} accessible={false}>
                  <Text variant="micro" tone="done" tabular>{`+${footprint.add}`}</Text>
                  {` `}
                  <Text variant="micro" tone="error" tabular>{`−${footprint.del}`}</Text>
                </Text>
              )
            : null}
          {wt
            ? (
                <View style={s.wt}>
                  <FolderGit2 size={12} strokeWidth={1.85} color={t.colors.fgFaint} />
                  <Text variant="monoSm" tone="subtle" numberOfLines={1} ellipsizeMode="middle" style={s.wtName}>{wt}</Text>
                </View>
              )
            : null}
        </View>
        {doing ? <Text variant="caption" tone="running" numberOfLines={1} style={s.said}>{doing}…</Text> : null}
        {said ? <Text variant="caption" tone="faint" numberOfLines={1} style={s.said}>{said}</Text> : null}
      </View>
      {chevron && onPress ? <ChevronRight size={18} strokeWidth={2} color={t.colors.fgFaint} style={s.chev} /> : null}
    </Pressable>
  )
}

const useStyles = makeStyles(t => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: touch.row2,
    paddingLeft: space[4],
    paddingRight: space[3],
    paddingVertical: space[2],
    gap: space[3],
  },
  current: { backgroundColor: t.colors.bgActive },
  pressed: { backgroundColor: t.colors.bgActive },
  dot: { width: 18, alignItems: 'center', alignSelf: 'flex-start', paddingTop: 4 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  title: { flex: 1, color: t.colors.fgMuted },
  titleOn: { color: t.colors.fg, ...t.fonts.medium },
  titleArchived: { color: t.colors.fgSubtle },
  time: { flexShrink: 0 },
  sub: { flex: 1, minWidth: 0 },
  said: { marginTop: 1 },
  footprint: { flexShrink: 0 },
  wt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    maxWidth: '45%',
    paddingHorizontal: 5,
    minHeight: 18,
    borderRadius: 4,
    backgroundColor: t.colors.bgHover,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.colors.lineSoft,
  },
  wtName: { flexShrink: 1 },
  chev: { marginLeft: -space[1] },
}))
