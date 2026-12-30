import { memo, useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ellipsis } from 'lucide-react-native'
import { contextLevel, contextPercent } from '~/agents/context'
import { AGENTS, type Thread } from '~/types/chat'
import { itemNumber } from '~/utils/forge'
import { ChatApproval } from '@/chat/ChatApproval'
import { ChatQuestion } from '@/chat/ChatQuestion'
import { workingActivity } from '@/chat/ChatWorking'
import { footprintLabel, replyFootprint } from '@/chat/changes'
import { elsewhereCaption } from '@/chat/elsewhere'
import { threadPreview } from '@/chat/preview'
import { checkSummary, isJobUrl } from '@/chat/pulls'
import { isUnread, rowText } from '@/chat/rowText'
import { chatTitle } from '@/chat/texts'
import { formatDuration, shortAgo, useNow } from '@/chat/time'
import { useT, type Translate } from '@/i18n'
import { validRef } from '@/remote/forge'
import { memberName } from '@/run/memberName'
import { useLinks } from '@/state/links'
import { useTeamRuns } from '@/state/teamRuns'
import { useThreads } from '@/state/threads'
import { makeStyles, space } from '@/theme'
import { Button, IconButton, ListRow, RipenessDot, Text, dotStatus, edge, haptic, type ListRowProps } from '@/ui'
import { InList } from '@/ui/metrics'
import { sectionKeys, startedAt, type Section } from './board'
import { missionControlChat } from './navigation'
import { shownTags } from './organizer'
import { useBoard } from './settings'
import { ChatTools } from './Tools'

function RunClock({ start }: { start: number }) {
  const now = useNow(1000)
  return <Text variant="caption" tone="subtle" tabular>{formatDuration(Math.max(0, now - start))}</Text>
}

/** What this phone's run waits for, answered here with the chat's own cards. */
function Requests({ chat }: { chat: Thread }) {
  const agentName = AGENTS[chat.agent].name
  return chat.messages.flatMap(m => m.parts.map((part, index) => {
    if ((part.type !== 'approval' && part.type !== 'question') || part.state !== 'pending') return null
    const key = `${m.id}-${index}-${part.id}`
    return part.type === 'approval'
      ? <ChatApproval key={key} agentName={agentName} part={part} onResolve={allow => useThreads.getState().resolveApproval(chat.id, m.id, index, allow)} />
      : <ChatQuestion key={key} agentName={agentName} part={part} onAnswer={answers => useThreads.getState().answerQuestion(chat.id, m.id, index, answers)} />
  }))
}

/** What the person set on it themselves, and what is due: first in a quiet row's second line. */
function markWords(mark: ReturnType<typeof useBoard.getState>['marks'][string] | undefined, now: number, tr: Translate, member: string): string[] {
  return [
    mark?.until && now >= mark.until ? tr('m.mission.reminderDue') : '',
    mark?.pin ? tr('m.mission.pinned') : '',
    mark?.priority === 'High' || mark?.priority === 'Low' ? tr('m.mission.priorityIs', { level: tr(mark.priority === 'High' ? 'runUI.high' : 'runUI.low') }) : '',
    ...shownTags(mark?.tags ?? '', tr).split(',').map(tag => tag.trim()),
    member,
  ].filter(Boolean)
}

/** The preview marks the person's own words with an English "You:". */
const said = (chat: Thread, tr: Translate) => threadPreview(chat).replace(/^You: /, `${tr('chat.message.you')}: `)

/**
 * A chat on the board, as Home has it: its dot, title and age, and under them what goes on and where. What it asks is
 * answered under the row; everything else there is to do with it is in its sheet (the button at the end, or a long press).
 */
export const ChatRow = memo(function ChatRow({ chat, section, project, place, byProject, showAgent, now, shared, onReview }: {
  chat: Thread
  section: Section
  project: string
  /** Where it runs, when the board has more than one place. */
  place: string
  byProject: boolean
  showAgent: boolean
  now: number
  /** Files another run is editing too. */
  shared?: string[]
  onReview?: (chat: Thread) => void
}) {
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const [tools, setTools] = useState(false)
  const remote = useThreads(st => st.elsewhere[chat.id])
  const live = useThreads(st => st.live[chat.id])
  const mark = useBoard(st => st.marks[chat.id])
  // Its run is here only once it was read; until then nothing names the member.
  const member = useTeamRuns(st => (chat.team ? st.runs[chat.team.run]?.run.personas.find(p => p.id === chat.team?.persona) : undefined))
  const running = section === 'running'
  const waiting = section === 'waiting'

  const link = chat.links?.find(l => l.kind === 'pr' && validRef(l))
  const item = useLinks(st => link && st.details[link.key]?.item)
  useEffect(() => {
    if (link && !remote && !running && !waiting) void useLinks.getState().load(chat.id, link, chat.projectPath, false, true)
  }, [link?.key, running, waiting, !!remote, chat.projectPath, chat.id])
  const checks = item ? checkSummary(item) : null
  const failures = item?.checkRuns.filter(c => c.state === 'failure') ?? []
  const failed = failures.length === 1 && isJobUrl(failures[0]!.url) ? failures[0]! : undefined

  const doing = useMemo((): { text: string; tone: ListRowProps['subtitleTone'] } | null => {
    if (waiting) return { text: remote ? tr('m.chat.elsewhereWaiting') : rowText(chat, tr)?.text ?? tr('shell.status.waiting'), tone: 'waiting' }
    if (running) {
      const tasks = live?.idle ? live.tasks.filter(task => task.status === 'running').length : 0
      return { text: workingActivity(remote ? { ...chat, status: remote.status } : chat, tasks, live?.reconnecting ? place || project : null), tone: 'running' }
    }
    if (section === 'error') return { text: rowText(chat, tr)?.text ?? tr('shell.status.error'), tone: 'error' }
    return null
  }, [chat, remote, live, project, place, section, running, waiting, tr])
  const quiet = useMemo(() => {
    if (doing) return ''
    const footprint = section === 'finished' ? replyFootprint(chat) : null
    return footprint ? footprintLabel(footprint) : said(chat, tr)
  }, [chat, doing, section, tr])

  const marks = markWords(mark, now, tr, member ? memberName(member, tr) : '')
  // Only once the conversation runs short: until then the sheet says it.
  const full = section !== 'settled' && chat.context && contextLevel(chat.context) !== 'ok' ? contextPercent(chat.context) : null
  const context = full === null ? '' : tr('chat.context.share', { pct: full })
  const line = [doing?.text, running && remote ? elsewhereCaption(remote, now) : '', ...marks, context, quiet].filter(Boolean).join(' · ')
  const location = [project, place].filter(Boolean).join(' · ')
  const title = chatTitle(chat.title)
  const status = remote?.status ?? dotStatus(chat)
  const age = shortAgo(chat.updatedAt, now)
  const strong = waiting || isUnread(chat)

  const open = () => router.push(missionControlChat(chat.id))
  const openTools = () => { haptic('select'); setTools(true) }
  const openPull = link
    ? () => (failed?.url
        ? router.push({ pathname: '/check', params: { chat: chat.id, key: link.key, url: failed.url, name: failed.name, workflow: failed.workflow ?? '' } })
        : router.push({ pathname: '/pull', params: { chat: chat.id, key: link.key } }))
    : undefined
  const review = onReview ? () => onReview(chat) : undefined
  const trouble = link && checks && checks.tone !== 'success' ? `${itemNumber(link)} · ${checks.text}` : ''
  const summary = [
    doing?.text || tr(sectionKeys[section]), trouble && link && itemNumber(link), ...marks, context, AGENTS[chat.agent].name,
    running && remote ? elsewhereCaption(remote, now) : '', !running && !waiting && age,
  ].filter(Boolean).join(' · ')
  // Closing the sheet comes first: a screen cannot be pushed under a native one.
  const leave = (then: () => void) => () => { setTools(false); setTimeout(then, 350) }
  return (
    <View>
      <ListRow
        title={title}
        titleLines={2}
        contextLine={byProject ? undefined : [location, showAgent && AGENTS[chat.agent].name].filter(Boolean).join(' · ')}
        titleTone={section === 'settled' ? 'subtle' : 'fg'}
        strong={strong}
        subtitle={byProject ? summary : line || undefined}
        subtitleTone={doing?.tone}
        subtitleLines={byProject || doing || marks.length || section === 'finished' ? 2 : 1}
        leading={<RipenessDot status={status} />}
        accessory="none"
        trailing={(
          <View style={s.actions}>
            {running || waiting ? <RunClock start={startedAt(chat)} /> : byProject ? null : <Text variant="caption" tone="subtle" tabular>{age}</Text>}
            <IconButton icon={Ellipsis} label={tr('m.mission.moreFor', { name: title })} edge="end" onPress={openTools} />
          </View>
        )}
        accessibilityLabel={[title, location, AGENTS[chat.agent].name, doing ? '' : tr(`shell.status.${status}`), line, age].filter(Boolean).join(', ')}
        a11yActions={[{ id: 'tools', label: tr('m.mission.chatTools') }]}
        onA11yAction={openTools}
        accessibilityHint={review ? tr('m.mission.reviewHint') : undefined}
        onPress={review ?? open}
        onLongPress={openTools}
      />
      {shared?.length ? <Text variant="caption" tone="waiting" style={s.note}>{tr('m.mission.editedElsewhere')} · {shared.join(', ')}</Text> : null}
      {!byProject && trouble ? <View style={s.acts}><Button size="sm" variant="ghost" edge="start" label={trouble} onPress={openPull} /></View> : null}
      {waiting && !remote && !chat.team ? <InList.Provider value={false}><View style={s.requests}><Requests chat={chat} /></View></InList.Provider> : null}
      {tools
        ? (
            <ChatTools
              chat={chat}
              remote={!!remote}
              where={location}
              pull={link ? { title: [itemNumber(link), link.title].filter(Boolean).join(' '), checks: checks?.text } : undefined}
              onPull={openPull && leave(openPull)}
              onTeam={chat.team ? leave(() => router.push({ pathname: '/team', params: { path: chat.projectPath, id: chat.team!.run } })) : undefined}
              onReview={review && leave(review)}
              onOpen={leave(open)}
              onClose={() => setTools(false)}
            />
          )
        : null}
    </View>
  )
})

const useStyles = makeStyles(() => ({
  actions: { alignItems: 'flex-end' },
  // Under the row's own words.
  note: { paddingLeft: edge.text, paddingRight: edge.start, paddingBottom: space[2] },
  acts: { paddingLeft: edge.text, paddingRight: edge.start, paddingBottom: space[2] },
  // The cards reach 8 out of it, as they do in a chat.
  requests: { paddingHorizontal: edge.start, paddingBottom: space[2] },
}))
