import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { AGENTS, cliOf, waitingFor, type Message, type Thread } from '~/types/chat'
import { baseName } from '~/utils/paths'
import { stripCd } from '~/utils/toolRows'
import { parseEnvPath } from '~/utils/envPath'
import { t as say, useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import type { ElsewhereRun } from '@/state/threadModel'
import { Button, RipenessDot, Text } from '@/ui'
import { ComposerRow } from './ComposerRow'
import { elsewhereCaption } from './elsewhere'
import { toolLabel } from './texts'
import { formatDuration } from './time'

export interface ChatWorkingProps {
  thread: Thread
  /** Background tasks still running once the answer is written (the run is open only for them). */
  waitingOnTasks?: number
  /**
   * The run lost its connection and is being attached again: the environment's name. The agent
   * keeps working there meanwhile, so this is said calmly, in place of what it is doing.
   */
  reconnectingTo?: string | null
  /**
   * Another computer is running this chat (the desktop, usually): this phone only watches. The
   * thread's own status is Working either way, so the run says what it is.
   */
  elsewhere?: ElsewhereRun | null
  /** The background tasks' button. */
  tasks?: ReactNode
  /** Ends the turn. Left out where nothing here can. */
  onStop?: () => void
  /** Goes to what it waits for, while it waits for the person. */
  onShow?: () => void
  /** Nothing follows in the box. */
  last?: boolean
}

/** Where a turn steered on its way began: a steer puts your message and an empty reply behind the one still going on. */
function turnStart(messages: readonly Message[]): { at: number; steered: boolean } {
  const asked = (from: number) => { let i = from; while (i >= 0 && messages[i]!.role !== 'user') i--; return i }
  let at = asked(messages.length - 1)
  let steered = false
  while (at > 0) {
    const before = messages[at - 1]!
    if (before.role !== 'agent' || before.outcome || before.idle || messages.at(-1)?.role !== 'agent') break
    const earlier = asked(at - 1)
    if (earlier < 0) break
    at = earlier
    steered = true
  }
  return { at, steered }
}

/** Only the conversation is being compacted: asked for with `/compact`, or by the desktop in a break. */
function compacting(t: Thread): boolean {
  const last = t.messages.at(-1)
  if (last?.role !== 'agent' || last.parts.length) return false
  if (last.idle) return true
  const asked = t.messages.at(-2)
  return cliOf(t.agent) === 'claude' && asked?.role === 'user' && asked.parts.some(p => p.type === 'text' && /^\/compact(\s|$)/.test(p.text))
}

/** What the agent is doing right now, in words (the desktop's `ChatWorking.vue`), in the language shown now. */
export function workingActivity(t: Thread, waitingOnTasks = 0, reconnectingTo: string | null = null): string {
  const agent = AGENTS[t.agent].name
  if (t.status === 'queued' && t.awaitingWorktree) return say('chat.working.making', { term: say('chat.terms.worktree') })
  if (t.status === 'queued') return say('chat.working.starting', { agent })
  if (t.status === 'waiting') return say(`chat.working.waitingFor.${waitingFor(t)}`)
  if (reconnectingTo) return say('chat.working.reconnecting', { name: reconnectingTo })
  if (waitingOnTasks) return say('shell.sidebar.waitingOnTasks', {}, waitingOnTasks)
  if (compacting(t)) return say('chat.working.compacting')
  const last = t.messages[t.messages.length - 1]
  const part = last?.role === 'agent' ? last.parts[last.parts.length - 1] : undefined
  if (!part) return turnStart(t.messages).steered ? say('chat.working.working') : say('chat.working.startingUp', { agent })
  if (part.type === 'thinking' && part.seconds === 0) return say('chat.working.thinking')
  if (part.type === 'text') return say('chat.working.writing')
  if (part.type !== 'tool' || part.status !== 'running') return say('chat.working.working')
  // The step in its own words, else what kind of thing it does and to what.
  if (part.description) return part.description
  const target = (part.target || '').split('\n')[0]!.trim()
  switch (part.tool) {
    case 'read':
    case 'edit':
    case 'write':
      return target ? `${say(`chat.tool.doing.${part.tool}`)} ${baseName(target)}` : say(`chat.working.${part.tool}`)
    case 'bash': {
      const command = stripCd(target, [t.worktree, t.projectPath].map(f => (f ? parseEnvPath(f)?.dir ?? f : null)))
      return command ? `${say('chat.tool.doing.bash')} ${command}` : say('chat.working.bash')
    }
    case 'search':
    case 'web':
      return target ? `${say(`chat.tool.doing.${part.tool}`)} ${target}` : say(`chat.working.${part.tool}`)
    default:
      return part.label ? `${toolLabel(part.label)} ${target}`.trim() : say('chat.working.other')
  }
}

/**
 * The first line of the composer's box while the agent works: the thread's ripeness dot, what it is doing, for how long,
 * its background tasks and the button that stops it. Present from the moment a message is sent until the turn ends, so
 * the chat never looks idle while something runs.
 */
export function ChatWorking({ thread: saved, waitingOnTasks = 0, reconnectingTo = null, elsewhere = null, tasks, onStop, onShow, last }: ChatWorkingProps) {
  const s = useStyles()
  const tr = useT()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const thread = elsewhere ? { ...saved, status: elsewhere.status } : saved
  const startedAt = thread.messages[turnStart(thread.messages).at]?.createdAt ?? thread.updatedAt
  const waiting = thread.status === 'waiting'
  // The open approval or question is on the other computer's screen, so the words are not "your approval".
  const activity = elsewhere && waiting ? tr('m.composer.waitsForYou') : workingActivity(thread, waitingOnTasks, reconnectingTo)
  const caption = elsewhere ? elsewhereCaption(elsewhere, now) : null
  const elapsed = formatDuration(Math.max(0, now - startedAt))
  const show = waiting && !elsewhere ? onShow : undefined
  /** Beside the tasks' button there is no room for both: what it waits for has to be read whole. */
  const under = waiting && !!tasks

  return (
    <ComposerRow
      leading={<RipenessDot status={thread.status} />}
      onPress={show}
      label={`${activity}, ${elapsed}`}
      hint={tr('m.composer.showWaiting')}
      last={last}
      end={tasks || (onStop && !elsewhere)
        ? <>{tasks}{onStop && !elsewhere ? <View><Button label={tr('chat.stop')} size="sm" haptic="medium" onPress={onStop} /></View> : null}</>
        : undefined}
    >
      <View style={s.line}>
        <Text variant="bodySm" tone={waiting ? 'waiting' : 'fg'} numberOfLines={under ? 3 : waiting ? 2 : 1} style={s.activity} accessibilityLiveRegion="polite">{activity}</Text>
        {under ? null : <Text variant="bodySm" tone="subtle" tabular numberOfLines={1} style={s.elapsed}>{elapsed}</Text>}
      </View>
      {under ? <Text variant="caption" tone="subtle" tabular>{elapsed}</Text> : null}
      {caption ? <Text variant="caption" tone="subtle" numberOfLines={2}>{caption}</Text> : null}
    </ComposerRow>
  )
}

const useStyles = makeStyles(() => ({
  line: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
  activity: { flexShrink: 1 },
  elapsed: { flexShrink: 0 },
}))
