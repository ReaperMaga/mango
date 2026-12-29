import { useMemo, useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import { Ellipsis, FileText, Pin, Reply } from 'lucide-react-native'
import { AGENTS, type Attachment, type Message, type QuestionAnswers, type Thread } from '~/types/chat'
import { formatCost, formatTokens } from '~/agents/context'
import { parseEnvPath } from '~/utils/envPath'
import { replyPreview } from '~/utils/replies'
import { readable } from '~/slices/replies'
import { useT } from '@/i18n'
import { Folded } from '@/slices/parts'
import { useSliceRuns } from '@/state/sliceRuns'
import { useThreads } from '@/state/threads'
import type { ToolCalls } from '@/state/prefsModel'
import { makeStyles, space, useTheme, type Theme } from '@/theme'
import { IconButton, Text, edge, height, icon, line } from '@/ui'
import { ChatApproval } from './ChatApproval'
import { ChatChanges } from './ChatChanges'
import { ChatMarkdown } from './ChatMarkdown'
import { PictureViewer } from './ChatPicture'
import { ChatQuestion } from './ChatQuestion'
import { ChatSteps } from './ChatSteps'
import { ChatRows, ChatTool } from './ChatTool'
import { segmentsOf, tookOf } from './segments'
import { noticeText } from './texts'
import { clockOf } from './time'

/** Which tool rows show, as the desktop's Settings > Behaviour. Approvals, questions and errors always show. */
export type ToolCallsMode = ToolCalls

export interface ChatMessageProps {
  message: Message
  thread: Thread
  /** The chat's last message: while a run is active it is still being written. */
  last?: boolean
  toolCalls?: ToolCallsMode
  /** `index` is the part's position in `message.parts`. */
  onResolveApproval?: (index: number, allow: boolean) => void
  onAnswerQuestion?: (index: number, answers: QuestionAnswers | null) => void
  /** Open a sub-agent's chat from the tool row that started it. */
  onOpenChild?: (childId: string) => void
  /** Open the message's actions (copy, pin, edit, ask again, branch). Without it the message has no menu. */
  onActions?: (message: Message) => void
  /** The message this one answers, as a quiet line in its box. */
  source?: Message
  /** That line was pressed: go to the message with this id. */
  onJump?: (messageId: string) => void
}

/**
 * One message (the desktop's `ChatMessage.vue`). Yours is a quote box across the column. The agent's has no container:
 * prose on the sheet with its steps, approvals and questions in order, then the files it changed and one last line.
 */
export function ChatMessage(props: ChatMessageProps) {
  return props.message.role === 'user' ? <Mine {...props} /> : <Answer {...props} />
}

/** Whether a chat is one of a run of slices. Those of the earlier kind stay as they are. */
const useInSlices = ({ team }: Thread) => useSliceRuns(st => !!team && !!st.runs[team.run])

function Mine({ message, thread, onActions, source, onJump }: ChatMessageProps) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  // What Mango told an agent of a run is long, and what the agent did is what the chat is read for.
  const told = useInSlices(thread) && !!message.fromAgent
  const text = message.parts.flatMap(p => (p.type === 'text' ? [p.text] : [])).join('\n\n')
  const sent = clockOf(message.createdAt)
  return (
    <View>
      {message.fromAgent
        ? <Text variant="caption" tone="subtle" style={s.from}>{thread.team ? tr('orchestrator.chat.task') : tr('chat.message.taskFrom', { agent: AGENTS[thread.agent].name })}</Text>
        : null}
      <View style={s.me}>
        {source
          ? (
              <Pressable
                onPress={() => onJump?.(source.id)}
                disabled={!onJump}
                accessibilityRole="button"
                accessibilityHint={tr('chat.message.jumpToOriginal')}
                style={({ pressed }) => [s.source, pressed && s.dim]}
              >
                <Reply size={icon.small} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
                <Text variant="caption" tone="muted">{tr(source.role === 'user' ? 'chat.message.you' : 'chat.message.agent')}</Text>
                <Text variant="caption" tone="subtle" numberOfLines={1} style={s.preview}>{replyPreview(source)}</Text>
              </Pressable>
            )
          : null}
        <View style={s.mine}>
          <View style={s.said}>
            {!text ? null : told ? <Folded path={thread.projectPath} text={text} lines={3} markdown boxed /> : <Text variant="chat" selectable>{text}</Text>}
            {message.attachments?.length
              ? <View style={s.files} accessibilityLabel={tr('chat.attachments')}>{message.attachments.map(a => <Attached key={a.id} file={a} />)}</View>
              : null}
            <Text variant="caption" tone="subtle" tabular accessibilityLabel={message.writtenAt ? tr('chat.message.written', { written: clockOf(message.writtenAt), sent }) : sent}>{sent}</Text>
          </View>
          {message.pinned ? <PinMark /> : null}
          {onActions ? <IconButton icon={Ellipsis} label={tr('m.chat.actions')} edge="end" onPress={() => onActions(message)} style={s.actions} /> : null}
        </View>
      </View>
    </View>
  )
}

function Answer({ message, thread, last = false, toolCalls = 'all', onResolveApproval, onAnswerQuestion, onOpenChild, onActions }: ChatMessageProps) {
  const tr = useT()
  const s = useStyles()
  // Pictures in replies are read where the chat works: its worktree, else the project.
  const workdir = useThreads(st => st.workdirFor(thread.id)) ?? thread.projectPath
  // While the run only waits on background tasks, this answer is complete.
  const idle = useThreads(st => !!st.live[thread.id]?.idle)
  const rows = useMemo(() => ({
    chatId: thread.id,
    folders: [workdir, thread.projectPath, thread.worktree].flatMap(p => (p ? [p, parseEnvPath(p)?.dir ?? ''] : [])).filter(Boolean),
  }), [thread.id, workdir, thread.projectPath, thread.worktree])
  // An agent of a run answers in a form Mango reads. Here is what it says in it.
  const inSlices = useInSlices(thread)
  const agentName = AGENTS[thread.agent].name
  const parts = message.parts
  const live = last && !idle && ['running', 'queued', 'waiting'].includes(thread.status)
  const lastText = parts.map(p => p.type).lastIndexOf('text')

  return (
    <ChatRows.Provider value={rows}>
      <View style={s.agent}>
        {segmentsOf(parts, toolCalls, live).map((seg) => {
          if (seg.kind === 'steps') return <ChatSteps key={seg.key} steps={seg.steps} live={live} onOpenChild={onOpenChild} />
          const p = seg.part
          switch (p.type) {
            case 'tool':
              return <ChatTool key={seg.key} part={p} onOpenChild={onOpenChild} />
            case 'approval':
              return <ChatApproval key={seg.key} part={p} agentName={agentName} onResolve={allow => onResolveApproval?.(seg.i, allow)} />
            case 'question':
              return <ChatQuestion key={seg.key} part={p} agentName={agentName} onAnswer={a => onAnswerQuestion?.(seg.i, a)} />
            case 'notice':
              return (
                <Text
                  key={seg.key}
                  variant="bodySm"
                  tone={p.level === 'error' ? 'error' : 'muted'}
                  selectable
                  accessibilityRole={p.level === 'error' ? 'alert' : undefined}
                  style={s.block}
                >
                  {noticeText(p.text)}
                </Text>
              )
            case 'text': {
              const text = inSlices ? readable(p.text, live) : p.text
              // Only the block so far: there is nothing to read in it yet.
              if (inSlices && !text) return null
              return (
                <View key={seg.key} style={s.block}>
                  <ChatMarkdown text={text} base={workdir} streaming={live && seg.i === lastText && seg.i === parts.length - 1} />
                </View>
              )
            }
          }
          return null
        })}
        {!live ? <ChatChanges message={message} thread={thread} /> : null}
        {!live && parts.length ? <Foot message={message} onActions={onActions} label={tr('m.chat.actions')} /> : null}
      </View>
    </ChatRows.Provider>
  )
}

/** One last line: when, for how long, what it used, and the way to its actions at the end. */
function Foot({ message, label, onActions }: { message: Message; label: string; onActions?: (message: Message) => void }) {
  const tr = useT()
  const s = useStyles()
  const clock = clockOf(message.createdAt)
  const took = tookOf(message, tr)
  const u = message.usage
  const used = u ? [tr('chat.message.usage', { input: formatTokens(u.input), output: formatTokens(u.output) }), ...(u.costUsd !== undefined ? [formatCost(u.costUsd)] : [])] : []
  return (
    <View style={s.foot}>
      <Text variant="caption" tone="subtle" tabular style={s.when} accessibilityLabel={[clock, took?.said, ...used].filter(Boolean).join(', ')}>
        {[clock, took?.text, ...used].filter(Boolean).join(' · ')}
      </Text>
      {message.pinned ? <PinMark /> : null}
      {onActions ? <IconButton icon={Ellipsis} label={label} edge="end" onPress={() => onActions(message)} /> : null}
    </View>
  )
}

function PinMark() {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  return (
    <View style={s.pin} accessible accessibilityLabel={tr('chat.pane.pinned')}>
      <Pin size={icon.small} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
    </View>
  )
}

/** A file sent along. A picture shows the desktop's own small preview (a data URL: never fetched) and opens large. */
function Attached({ file }: { file: Attachment }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const [open, setOpen] = useState(false)
  const thumb = file.thumb?.startsWith('data:image/') ? file.thumb : null
  const name = <Text variant="bodySm" numberOfLines={1} style={s.fileName}>{file.name}</Text>
  if (!thumb) {
    return (
      <View style={s.file}>
        <FileText size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
        {name}
      </View>
    )
  }
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="imagebutton" accessibilityLabel={tr('chat.view', { name: file.name })} style={({ pressed }) => [s.file, s.picture, pressed && s.dim]}>
        <Image source={{ uri: thumb }} style={s.thumb} resizeMode="cover" accessibilityIgnoresInvertColors />
        {name}
      </Pressable>
      {open ? <PictureViewer uri={thumb} name={file.name} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

/** Above and below a line of yours, so that one line and its button are 44 high. */
const padOf = (t: Theme) => Math.max(space[1], (height.row - t.type.chat.lineHeight) / 2)
const useStyles = makeStyles(t => ({
  from: { marginBottom: space[1] },
  // From 8 to 8, its text on the text edge.
  me: {
    marginHorizontal: -edge.fill,
    paddingVertical: padOf(t),
    paddingHorizontal: edge.fill,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    backgroundColor: t.colors.bgQuote,
  },
  source: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: height.row, marginTop: -padOf(t) },
  preview: { flex: 1, minWidth: 0 },
  mine: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  said: { flex: 1, minWidth: 0, gap: space[1] },
  actions: { marginVertical: -padOf(t) },
  files: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginVertical: space[1] },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: height.row,
    maxWidth: '100%',
    paddingHorizontal: space[2],
    borderWidth: line.box,
    borderColor: t.colors.line,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
  },
  picture: { paddingLeft: space[1] },
  fileName: { flexShrink: 1 },
  thumb: { width: 52, height: 36, borderRadius: t.radius.xs },
  dim: { opacity: 0.7 },
  pin: { height: t.type.chat.lineHeight, justifyContent: 'center' },
  agent: { gap: space[1] },
  block: { paddingVertical: space[1] },
  foot: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: height.row },
  when: { flex: 1 },
}))
