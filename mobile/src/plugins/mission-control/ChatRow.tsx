import { useStrings } from '@/state/strings'
import { memo, useMemo, useState, useEffect } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { missionControlChat } from './navigation'
import { GitBranch } from 'lucide-react-native'
import { AGENTS, type Thread } from '~/types/chat'
import { workdirOf } from '~/utils/worktrees'
import { useAgentModels } from '@/agents/models'
import { useThreads } from '@/state/threads'
import { makeStyles, space, useTheme } from '@/theme'
import { AgentIcon, Button, RipenessDot, Text, edge } from '@/ui'
import { ChatApproval } from '@/chat/ChatApproval'
import { ChatQuestion } from '@/chat/ChatQuestion'
import { workingActivity } from '@/chat/ChatWorking'
import { elsewhereCaption } from '@/chat/elsewhere'
import { footprintLabel, replyFootprint } from '@/chat/changes'
import { threadPreview } from '@/chat/preview'
import { formatDuration, shortAgo, useNow } from '@/chat/time'
import { ChatTools } from './Tools'
import { useBoard } from './settings'
import { topics } from './organizer'
import { useLinks } from '@/state/links'
import { checkSummary, isJobUrl } from '@/chat/pulls'
import { validRef } from '@/remote/forge'
import { Ellipsis } from 'lucide-react-native'
import { IconButton } from '@/ui'
import { finishReview } from './review'
import { startedAt, usageLabel, type Section } from './board'

function RunClock({ start }: { start: number }) {
  const now = useNow(1000)
  return <Text variant="caption" tone="subtle" tabular>{formatDuration(Math.max(0, now - start))}</Text>
}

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

export const ChatRow = memo(function ChatRow({ chat, section, project, place, now, first, shared, onReview }: {
  chat: Thread; section: Section; project: string; place: string; now: number; first: boolean
  shared?: string[]
  onReview?: (chat: Thread) => void
}) {
  const tr = useStrings()
  const router = useRouter()
  const t = useTheme()
  const s = useStyles()
  const remote = useThreads(st => st.elsewhere[chat.id])
  const live = useThreads(st => st.live[chat.id])
  const finished = section === 'finished'
  const running = section === 'running'
  const waiting = section === 'waiting'
  const open = () => router.push(missionControlChat(chat.id))
  const [tools, setTools] = useState(false)
  const mark = useBoard(st => st.marks[chat.id])
  const link = chat.links?.find(l => l.kind === 'pr' && validRef(l))
  const item = useLinks(st => link && st.details[link.key]?.item)
  useEffect(() => {
    if (link && !remote && !running && !waiting) void useLinks.getState().load(chat.id, link, chat.projectPath, false, true)
  }, [link?.key, running, waiting, !!remote, chat.projectPath, chat.id])
  const checks = item && checkSummary(item)
  const failures = item?.checkRuns.filter(c => c.state === 'failure') ?? []
  const failed = failures.length === 1 && failures[0]?.url && isJobUrl(failures[0].url) ? failures[0] : undefined
  const labels = [mark?.pin && tr('Pinned'), mark?.priority !== 'Normal' && mark?.priority && tr(mark.priority), ...topics(chat, mark), chat.team?.persona,
    mark?.until && now >= mark.until && tr('Reminder due')].filter(Boolean).join(' · ')
  const agent = AGENTS[chat.agent]
  const { label: model } = useAgentModels(chat.agent, workdirOf(chat), chat.model)
  const footprint = useMemo(() => replyFootprint(chat), [chat.messages])
  const usage = useMemo(() => usageLabel(chat), [chat.messages, chat.context])
  const activity = useMemo(() => {
    if (waiting) return remote ? 'Waiting for your response' : ''
    if (running) {
      const current = remote ? { ...chat, status: remote.status } : chat
      return workingActivity(current, live?.idle ? live.tasks.filter(task => task.status === 'running').length : 0, live?.reconnecting ? place : null)
    }
    const error = section === 'error' && chat.messages.at(-1)?.parts.find(p => p.type === 'notice' && p.level === 'error')
    return error && error.type === 'notice' ? error.text : threadPreview(chat)
  }, [chat, remote, live, place, section, running, waiting])

  return (
    <View style={!first && s.divider}>
      <View style={s.line}>
      <Pressable onLongPress={() => setTools(true)} onPress={open} accessibilityRole="button" style={({ pressed }) => [s.row, s.flex, pressed && s.pressed]}>
        <View style={s.line}>
          <RipenessDot status={finished ? 'done' : remote?.status ?? chat.status} unseen={finished || waiting} size={14} />
          <Text variant="label" numberOfLines={2} style={s.flex}>{chat.title}</Text>
          {running || waiting
            ? <RunClock start={startedAt(chat)} />
            : <Text variant="caption" tabular tone="subtle">{shortAgo(chat.updatedAt, now)}</Text>}

        </View>
        <View style={s.details}>
          <View style={s.metadata}>
            <Text variant="captionStrong" tone="muted" numberOfLines={1} style={s.shrink}>{project}</Text>
            <Text variant="caption" tone="subtle" numberOfLines={1} style={s.shrink}>{place}</Text>
            {chat.branch ? <View style={s.pair}>
              <GitBranch size={13} color={t.colors.fgSubtle} />
              <Text variant="monoSm" tone="subtle" numberOfLines={1} ellipsizeMode="middle" style={s.shrink}>{chat.branch}</Text>
            </View> : null}
          </View>
          {labels ? <Text variant="captionStrong" tone="muted">{labels}</Text> : null}
          {shared?.length ? <Text variant="caption" tone="waiting">{tr('Also edited by another run')} · {shared.join(', ')}</Text> : null}
          {activity ? <Text variant="bodySm" tone={running ? 'running' : waiting ? 'waiting' : 'muted'} numberOfLines={2}>{activity}</Text> : null}
          {remote ? <Text variant="caption" tone="subtle">{elsewhereCaption(remote, now)}</Text> : null}
          <View style={[s.metadata, s.stats]}>
            <View style={s.pair}>
              <AgentIcon agent={chat.agent} />
              <Text variant="caption" tone="subtle" numberOfLines={1} style={s.shrink}>{agent.name}{chat.model !== 'default' ? ` · ${model}` : ''}</Text>
            </View>
            {footprint ? <Text variant="caption" tone="subtle" tabular>{footprintLabel(footprint)}</Text> : null}
          </View>
          {usage ? <Text variant="caption" tone="subtle" tabular>{usage}</Text> : null}
        </View>
      </Pressable>
      <IconButton label={tr('Chat tools')} icon={Ellipsis} onPress={() => setTools(true)} />
      </View>
      {chat.team ? <Button variant="ghost" label={tr('Team progress')} onPress={() => router.push({ pathname: "/team", params: { path: chat.projectPath, id: chat.team!.run } })} /> : null}
      {link ? <Button variant="ghost" size="sm" label={'#' + link.number + ' · ' + (checks?.text ?? link.state ?? tr('Open checks'))}
        onPress={() => failed?.url ? router.push({ pathname: '/check', params: { chat: chat.id, key: link.key, url: failed.url, name: failed.name, workflow: failed.workflow ?? '' } })
          : router.push({ pathname: '/pull', params: { chat: chat.id, key: link.key } })} /> : null}
      {tools ? <ChatTools chat={chat} remote={!!remote} close={() => setTools(false)} open={() => { setTools(false); setTimeout(open, 350) }} /> : null}
      {waiting && !remote && !chat.team ? <View style={s.requests}><Requests chat={chat} /></View> : null}
      {onReview ? (
        <View style={s.actions}>
          <Button size="sm" label={tr('Review')} onPress={() => onReview(chat)} />
          <Button size="sm" variant="ghost" label={tr('Mark read')} onPress={() => finishReview(useThreads.getState(), chat, 'read')} />
        </View>
      ) : null}
    </View>
  )
})

const useStyles = makeStyles(t => ({
  row: { gap: space[1], padding: space[3] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[2], rowGap: space[1] },
  stats: { justifyContent: 'space-between' },
  pair: { flexDirection: 'row', alignItems: 'center', gap: space[1], maxWidth: '100%' },
  details: { marginLeft: 14 + space[2], gap: space[1] },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.colors.lineSoft },
  pressed: { backgroundColor: t.colors.bgActive },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], paddingLeft: space[3] + 14 + space[2], paddingBottom: space[3] },
  // The cards reach 8 out of it, as they do in a chat.
  requests: { paddingHorizontal: edge.start, paddingBottom: space[2] },
}))
