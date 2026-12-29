import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, Keyboard, KeyboardAvoidingView, Platform, Pressable, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowDown, ArrowLeft, Camera, ChevronLeft, Ellipsis, FolderOpen, GitCompareArrows, Image as ImageIcon } from 'lucide-react-native'
import { AGENTS, awaitsUser, type BackgroundTask, type LinkedItem, type Message, type Thread } from '~/types/chat'
import { parseEnvPath } from '~/utils/envPath'
import { isHandoff } from '~/utils/handoff'
import { chatClosed, chatSeat } from '~/utils/projectRun'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { makeStyles, space, useTheme } from '@/theme'
import { Badge, Banner, Button, EmptyState, IconButton, ListRow, ListSection, Sheet, Text, edge, haptic, height, icon } from '@/ui'
import { ChatComposer, ChatContextSheet, ChatFind, ChatMessage, ChatMessageActions, ChatWorking } from '@/chat'
import { openYesNo } from '@/chat/answer'
import { ChatMissing } from '@/chat/ChatMissing'
import { ChatAnswer } from '@/chat/ChatAnswer'
import { ChatQueue } from '@/chat/ChatQueue'
import { ChatReplyTo } from '@/chat/ChatReplyTo'
import { ComposerBox, ComposerNotice, ComposerRow } from '@/chat/ComposerRow'
import { chatTitle } from '@/chat/texts'
import { dayLabel, sameDay } from '@/chat/time'
import { atEnd, awayFromEnd } from '@/chat/scrollEnd'
import { ChatTasks, ChatTasksSheet } from '@/chat/ChatTasks'
import { ChatLinksBar } from '@/chat/ChatLinks'
import { LinkPicker } from '@/chat/LinkPicker'
import { readTaskOutput } from '@/agents/run'
import { envOf } from '@/remote/chatSync'
import { LIVE_CHAT_MS } from '@/screens/livePoll'
import { useLiveChats } from '@/screens/useLiveChats'
import { useEnvs } from '@/state/envs'
import { useNetwork } from '@/state/network'
import { useSliceRuns } from '@/state/sliceRuns'
import { readOnlyChat, shownElsewhere } from '@/state/threadModel'
import { isBusy, useThreads, type QueuedMessage } from '@/state/threads'
import { usePrefs } from '@/state/prefs'
import { missionControlReturn } from '@/plugins/mission-control/navigation'
import type { ToolCalls } from '@/state/prefsModel'
import { ThreadActions } from '@/screens/ThreadActions'
import { useAttachments, type AttachSource } from '@/screens/useAttachments'
import { projectName } from '@/screens/names'
import { validRef } from '@/remote/forge'
import { useForge } from '@/screens/useForge'
import { PlanLimits } from '@/screens/PlanLimits'
import { usePlanUsage } from '@/screens/usePlanUsage'

/**
 * A chat: the conversation, and above the keyboard one box with what the chat waits for (the turn, the queue, a
 * question, what is replied to) and the composer. While the reader is at the bottom new output keeps it there; scrolled up, it stays
 * put. Being on screen marks the chat seen, so a turn that ends here does not ring its dot.
 */
export default function ChatScreen() {
  const s = useStyles()
  const t = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const headerHeight = useHeaderHeight()
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>()
  const enabled = usePrefs(st => st.plugins.includes('mission-control'))
  const tr = useT()
  const board = missionControlReturn(from, enabled)
  const goBack = () => board ? router.dismissTo(board) : router.back()
  const backOptions = board ? {
    headerBackVisible: false,
    headerLeft: () => (
      <IconButton icon={Platform.OS === 'ios' ? ChevronLeft : ArrowLeft}
        label={tr('m.composer.backToBoard')} onPress={goBack} />
    ),
  } : {}
  const thread = useThreads(st => st.threads[id] ?? null)
  // It was here: when it goes while it is open, it was deleted.
  const [had, setHad] = useState(!!thread)
  if (thread && !had) setHad(true)
  const draft = useThreads(st => st.drafts[id] ?? '')
  const queue = useThreads(st => st.queue[id])
  const live = useThreads(st => st.live[id])
  const replyId = useThreads(st => st.replying[id])
  const followUp = useThreads(st => st.followUp)
  const continued = useThreads(st => st.continued[id])
  const elsewhere = useThreads(st => st.elsewhere[id] ?? null)
  const toolCalls = usePrefs(st => st.toolCalls)
  const contextPending = useThreads(st => st.contextReading[id])
  // A chat from before Mango kept context readings gets one when it opens (no turn is run).
  useEffect(() => { void useThreads.getState().readContext(id) }, [id])
  // A sub-agent's chat shows the links of the chat that started it, as on the desktop.
  const root = useThreads(st => (st.threads[id] ? st.rootOf(id) : null))
  const links = root?.links ?? NO_LINKS
  const at = thread ? envOf(thread.projectPath) : null
  const env = useEnvs(st => (at ? st.envs.find(e => e.id === at.hostId) ?? null : null))
  const conn = useEnvs(st => (at ? st.status[at.hostId] : undefined))
  const offline = useNetwork(st => st.online === false)
  const [menu, setMenu] = useState(false)
  const [keyboard, setKeyboard] = useState(false)
  const [attachMenu, setAttachMenu] = useState(false)
  const [tasksOpen, setTasksOpen] = useState(false)
  const [linksOpen, setLinksOpen] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  // Between the back button and the two buttons at the end, on a narrow phone too.
  const titleWidth = Math.min(220, useWindowDimensions().width - 168)
  // The project's forge names the sheet ("Merge requests" on GitLab): read once it opens.
  const linksForge = useForge(linksOpen ? root?.projectPath ?? null : null)
  // The agent's plan limits, read once the usage sheet is open (a chat with nothing to read shows none).
  const planUsage = usePlanUsage(thread?.agent ?? 'claude', thread?.projectPath ?? '', contextOpen && !!thread)
  const readOutput = useCallback((taskId: string) => readTaskOutput(id, taskId), [id])
  const files = useAttachments(thread?.projectPath ?? null)
  const [findOpen, setFindOpen] = useState(false)
  const [actionsFor, setActionsFor] = useState<string | null>(null)
  const [away, setAway] = useState(false)
  const list = useRef<FlatList<Row>>(null)
  const atBottom = useRef(true)
  /** Where the list stood at its last scroll event. */
  const scrolled = useRef(0)
  /** The content's measured height. The list's own `scrollToEnd` guesses it from older rows and may fall short. */
  const contentHeight = useRef(0)
  // While another computer works in it, its last step is under way: the copy here had to end it.
  const shown = useMemo(() => (thread ? shownElsewhere(thread, elsewhere) : null), [thread, elsewhere])
  const messages = shown?.messages
  // The chat it was sent from: a sub-agent's note names it.
  const parent = useThreads(st => (thread?.parentId ? st.threads[thread.parentId] ?? null : null))
  const slices = useSliceRuns(st => (thread?.team ? st.runs[thread.team.run]?.run : undefined))
  const question = useMemo(() => openYesNo(thread, { replying: !!replyId, elsewhere: !!elsewhere }), [thread, replyId, elsewhere])
  // The messages with a mark before the first of each day.
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = []
    ;(messages ?? []).forEach((message, index) => {
      const prev = messages![index - 1]
      if (!prev || !sameDay(prev.createdAt, message.createdAt)) out.push({ kind: 'day', key: `d:${message.id}`, ts: message.createdAt })
      out.push({ kind: 'message', key: message.id, message, last: index === messages!.length - 1 })
    })
    return out
  }, [messages])
  const openActions = useCallback((m: Message) => setActionsFor(m.id), [])

  // A run on another computer, and its end, show up here without a pull to refresh.
  useLiveChats(thread?.projectPath, LIVE_CHAT_MS, true)

  useFocusEffect(useCallback(() => {
    useThreads.getState().setViewing(id)
    return () => { if (useThreads.getState().viewing === id) useThreads.getState().setViewing(null) }
  }, [id]))

  // `/handoff` made the chat that goes on from this one: go there, but only if it happened while this one was looked at.
  const opened = useRef<string | null>(null)
  useEffect(() => {
    const first = opened.current !== id
    opened.current = id
    const store = useThreads.getState()
    const next = store.continued[id]
    if (!next) return
    store.clearContinued(id)
    if (!first && store.viewing === id) router.replace({ pathname: '/chat/[id]', params: { id: next, ...(from ? { from } : {}) } })
  }, [id, continued, from, router])

  // With the keyboard up the composer sits on it; the home indicator's inset is only for when it is down.
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboard(true))
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(false))
    return () => { show.remove(); hide.remove() }
  }, [])

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const m = e.nativeEvent
    // Only a scroll up stops following: an animated one on its way down to the end reports places short of it too.
    if (atEnd(m)) atBottom.current = true
    else if (m.contentOffset.y < scrolled.current - 1) atBottom.current = false
    scrolled.current = m.contentOffset.y
    // A little way up already: offer the way back down.
    const far = awayFromEnd(m)
    setAway(prev => (prev === far ? prev : far))
  }
  // Past the end on purpose: the scroll view stops at its last line.
  const toEnd = (animated: boolean) => list.current?.scrollToOffset({ offset: contentHeight.current, animated })
  const toLatest = () => { atBottom.current = true; toEnd(true) }
  const scrollTo = (messageIndex: number) => {
    const id = thread?.messages[messageIndex]?.id
    const at = rows.findIndex(r => r.kind === 'message' && r.message.id === id)
    if (at < 0) return
    atBottom.current = false
    list.current?.scrollToIndex({ index: at, animated: true, viewPosition: 0.1 })
  }
  const jumpTo = (messageIndex: number) => {
    setFindOpen(false)
    // The sheet's own exit first: the list scrolls under a closing modal otherwise.
    setTimeout(() => scrollTo(messageIndex), 350)
  }
  const follow = () => { if (atBottom.current) toEnd(false) }

  if (!thread) {
    return (
      <View style={s.screen}>
        <Stack.Screen options={{ ...backOptions, title: '' }} />
        <ChatMissing had={had} onBack={goBack} />
      </View>
    )
  }

  const busy = isBusy(thread)
  const agentName = AGENTS[thread.agent].name
  const tasksLeft = live?.idle ? live.tasks.filter(x => x.status === 'running').length : 0
  /**
   * A sub-agent's chat is written by its parent's run. A persona's chat in an Orchestrator run (`team`) is written by
   * the run's driver. Steer the team through the coordinator instead of sending into a member's chat.
   */
  const readOnly = readOnlyChat(thread)
  const quoted = replyId ? thread.messages.findIndex(m => m.id === replyId) : -1
  // What is written while a handoff is on its way goes into the chat that follows: nothing to steer.
  const lastAsked = thread.messages.findLast(m => m.role === 'user')?.parts[0]
  const steerable = busy && !(lastAsked?.type === 'text' && isHandoff(lastAsked.text))
  // The instance and the server it runs on, as names: "dev · forge".
  const place = !env ? at?.instance ?? '' : env.joined ? env.name : `${parseEnvPath(thread.projectPath)?.instance ?? ''} · ${env.name}`
  const store = useThreads.getState()

  const chatId = root?.id ?? id
  /** One linked item's screen; from the sheet, once the sheet has gone (iOS won't push under a closing modal). */
  const openLink = (l: LinkedItem, fromSheet = false) => {
    const go = () => router.push({ pathname: '/pull', params: { chat: chatId, key: l.key } })
    if (!fromSheet) return go()
    setLinksOpen(false)
    setTimeout(go, 350)
  }
  // With one item the bar goes straight to it, as the desktop's tool window does.
  const onLinksBar = () => {
    if (links.length === 1 && validRef(links[0]!)) openLink(links[0]!)
    else setLinksOpen(true)
  }

  const send = (text: string) => {
    store.setDraft(id, '')
    atBottom.current = true
    void store.send(id, text, files.take())
    requestAnimationFrame(() => toEnd(true))
  }

  /** A tap on the open question's No or Yes. The draft and its files stay for the next message. */
  const answer = (word: string) => {
    atBottom.current = true
    void store.send(id, word)
  }
  /** What waits for the person: at the end of the chat, unless something came after it. */
  const showWaiting = () => {
    const index = thread.messages.findLastIndex(m => m.parts.some(awaitsUser))
    if (index < 0 || index === thread.messages.length - 1) toLatest()
    else scrollTo(index)
  }

  const attachFrom = (source: AttachSource) => {
    setAttachMenu(false)
    // The sheet's own exit first: iOS won't present a picker over a closing modal.
    setTimeout(() => { void files.add(source) }, 350)
  }

  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  /** Back to the run it is of: to its slice, when it has one. */
  const toRun = () => {
    const { run, persona } = thread.team!
    const seat = slices && chatSeat(slices, persona)
    const slice = seat && 'slice' in seat ? seat.slice?.id : undefined
    router.push(slice
      ? { pathname: '/team-step', params: { path: thread.projectPath, id: run, step: slice } }
      : { pathname: '/team', params: { path: thread.projectPath, id: run } })
  }
  const working = busy || elsewhere
    ? (
        <ChatWorking
          thread={shown ?? thread}
          elsewhere={busy ? null : elsewhere}
          waitingOnTasks={tasksLeft}
          reconnectingTo={live?.reconnecting ? env?.name ?? place : null}
          tasks={live?.tasks.length ? <ChatTasks tasks={live.tasks} onPress={() => setTasksOpen(true)} /> : undefined}
          // A team's turn ends with its run, never from a member's chat.
          onStop={thread.team ? undefined : () => store.stop(id)}
          onShow={showWaiting}
        />
      )
    : null

  const header = (
    <Stack.Screen
      options={{
        ...backOptions,
        headerTitle: () => (
          <Pressable
            onLongPress={() => { haptic('select'); setMenu(true) }}
            accessibilityRole="header"
            style={[s.title, { maxWidth: titleWidth }]}
          >
            <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.2}>{chatTitle(thread.title)}</Text>
            <Text variant="caption" tone="subtle" numberOfLines={1} maxFontSizeMultiplier={1.2}>
              {[projectName(thread.projectPath), env && place].filter(Boolean).join(' · ')}
            </Text>
          </Pressable>
        ),
        headerRight: () => (
          <View style={s.headerButtons}>
            <IconButton icon={GitCompareArrows} label={tr('git.changes')} onPress={() => router.push({ pathname: '/changes', params: { path: thread.worktree ?? thread.projectPath, chat: chatId } })} />
            <IconButton icon={Ellipsis} label={tr('m.composer.chatActions')} onPress={() => setMenu(true)} />
          </View>
        ),
      }}
    />
  )

  return (
    <KeyboardAvoidingView
      style={s.screen}
      // Android draws edge to edge, so its window no longer resizes for the keyboard either.
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
      keyboardVerticalOffset={headerHeight}
    >
      {header}
      <ChatLinksBar links={links} onPress={onLinksBar} />
      <View style={s.list}>
        <FlatList
          ref={list}
          data={rows}
          keyExtractor={r => r.key}
          renderItem={({ item }) => (item.kind === 'day'
            ? <DayMark ts={item.ts} />
            : (
                <Item
                  message={item.message}
                  source={item.message.replyTo ? thread.messages.find(m => m.id === item.message.replyTo) : undefined}
                  thread={shown ?? thread}
                  last={item.last}
                  toolCalls={toolCalls}
                  onOpenChild={childId => router.push({ pathname: '/chat/[id]', params: { id: childId } })}
                  onActions={openActions}
                  onJump={messageId => scrollTo(thread.messages.findIndex(m => m.id === messageId))}
                />
              ))}
          onScrollToIndexFailed={(info) => {
            // The row is not measured yet: go near it, then try again.
            list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false })
            setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.1 }), 120)
          }}
          contentContainerStyle={[s.content, !thread.messages.length && s.emptyContent]}
          ListHeaderComponent={(
            <View style={s.head}>
              {thread.simulated ? <Badge label={tr('shell.usage.simulated')} style={s.center} /> : null}
              {offline
                ? (
                    <Banner
                      title={tr('m.errors.offline')}
                      message={busy ? tr('m.composer.offlineBusy', { agent: agentName, name: env?.name ?? place }) : tr('m.composer.offlineIdle')}
                    />
                  )
                : conn?.state === 'error' && env
                  ? <Banner tone="error" message={tr('m.composer.cantSend', { name: env.name, why: sayText(conn.message ?? '', tr) }).trim()} />
                  // A running chat says it in its working row.
                  : conn?.state === 'reconnecting' && env && !live?.reconnecting
                    ? <Banner message={tr('m.errors.reconnecting', { names: env.name })} />
                    : null}
            </View>
          )}
          ListEmptyComponent={(
            <EmptyState
              title={tr('chat.pane.hello', { project: projectName(thread.projectPath) })}
              body={thread.awaitingWorktree ? tr('m.composer.worktreeHint') : undefined}
            />
          )}
          onScroll={onScroll}
          scrollEventThrottle={32}
          onContentSizeChange={(_, h) => { contentHeight.current = h; follow() }}
          onLayout={follow}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          initialNumToRender={20}
        />
        {away
          ? (
              <View style={s.jump} pointerEvents="box-none">
                <Button icon={ArrowDown} label={tr(busy ? 'chat.pane.follow' : 'chat.pane.jump')} size="sm" onPress={toLatest} />
              </View>
            )
          : null}
      </View>
      <View style={[s.composer, { paddingBottom: keyboard ? space[2] : Math.max(insets.bottom, space[2]) }]}>
        {readOnly
          ? (
              <ComposerBox>
                {working}
                {thread.parentId
                  ? (
                      <ComposerRow last end={parent ? <Button label={tr('chat.pane.openParent')} size="sm" onPress={() => router.push({ pathname: '/chat/[id]', params: { id: parent.id } })} /> : undefined}>
                        <Text variant="caption" tone="muted" style={s.note}>
                          {tr('chat.pane.subNote', {
                            who: thread.agentType ? tr('chat.pane.subTyped', { type: thread.agentType }) : tr('chat.pane.sub'),
                            parent: parent ? chatTitle(parent.title) : tr('chat.pane.deletedChat'),
                          })}
                        </Text>
                      </ComposerRow>
                    )
                  : thread.team
                    ? (
                        <ComposerRow last end={<Button label={tr(slices ? 'm.slices.toRun' : 'm.run.progress')} size="sm" onPress={toRun} />}>
                          <Text variant="caption" tone="muted" style={s.note}>{tr(slices ? `slices.shell.${chatClosed(slices, thread.team.persona, true)!}` : 'm.chat.teamReadOnly')}</Text>
                        </ComposerRow>
                      )
                    : <ComposerRow last><Text variant="caption" tone="muted" style={s.note}>{tr('m.chat.providerElsewhere')}</Text></ComposerRow>}
              </ComposerBox>
            )
          : (
              <ChatComposer
                status={(
                  <>
                    {working}
                    <ChatQueue queue={queue ?? NO_QUEUE} steerable={steerable} onSteer={q => { atBottom.current = true; void store.sendNow(id, q) }} onRemove={q => store.dropQueued(id, q)} />
                    {question ? <ChatAnswer question={question} onAnswer={answer} /> : null}
                    {quoted >= 0
                      ? (
                          <ChatReplyTo
                            source={thread.messages[quoted]!}
                            onJump={() => scrollTo(quoted)}
                            onCancel={() => useThreads.setState(st => ({ replying: { ...st.replying, [id]: undefined } }))}
                          />
                        )
                      : null}
                    {files.error ? <ComposerNotice error text={files.error} onDismiss={files.clearError} /> : null}
                  </>
                )}
                workdir={store.workdirFor(id) ?? thread.projectPath}
                value={draft}
                onChangeText={text => store.setDraft(id, text)}
                onSend={send}
                running={busy}
                steers={steerable && (followUp === 'steer' || !!live?.idle)}
                started={thread.messages.length > 0}
                agent={thread.agent}
                model={thread.model}
                mode={thread.mode}
                effort={thread.effort ?? null}
                onModelChange={(model, efforts) => store.setModel(id, model, efforts)}
                onModeChange={mode => store.setMode(id, mode)}
                onEffortChange={effort => store.setEffort(id, effort)}
                autoFocus={!thread.messages.length}
                placeholder={question ? tr('chat.composer.answerPlaceholder') : undefined}
                attachments={files.files}
                onAttach={() => setAttachMenu(true)}
                onRemoveAttachment={files.remove}
                context={thread.context ?? null}
                contextPending={!!contextPending}
                onContext={() => setContextOpen(true)}
              />
            )}
      </View>
      <Sheet visible={attachMenu} onClose={() => setAttachMenu(false)} title={tr('m.composer.attachFiles')}>
        <ListSection footer={tr('m.composer.attachHint', { name: place, agent: agentName })}>
          <ListRow title={tr('m.composer.photoLibrary')} leading={<ImageIcon {...gray} />} accessory="none" onPress={() => attachFrom('photos')} />
          <ListRow title={tr('m.composer.takePhoto')} leading={<Camera {...gray} />} accessory="none" onPress={() => attachFrom('camera')} />
          <ListRow title={tr('m.composer.chooseFile')} leading={<FolderOpen {...gray} />} accessory="none" onPress={() => attachFrom('files')} />
        </ListSection>
      </Sheet>
      <ChatTasksSheet
        visible={tasksOpen && !!live?.tasks.length}
        onClose={() => setTasksOpen(false)}
        tasks={live?.tasks ?? NO_TASKS}
        onStop={taskId => store.stopTask(id, taskId)}
        readOutput={readOutput}
        childOf={subagentChat}
        onOpenChild={childId => router.push({ pathname: '/chat/[id]', params: { id: childId } })}
      />
      <ChatContextSheet
        visible={contextOpen}
        onClose={() => setContextOpen(false)}
        usage={thread.context ?? null}
        pending={!!contextPending}
        agentName={agentName}
        running={busy}
        extra={<PlanLimits state={planUsage} agentName={agentName} />}
        // Not through `send`: the draft and its attachments stay for the next message.
        onCompact={() => { atBottom.current = true; void store.send(id, '/compact') }}
      />
      <LinkPicker
        visible={linksOpen}
        onClose={() => setLinksOpen(false)}
        threadId={chatId}
        projectPath={root?.projectPath ?? thread.projectPath}
        links={links}
        home={linksForge}
        onOpen={l => openLink(l, true)}
      />
      <ThreadActions
        threadId={id}
        visible={menu}
        onClose={() => setMenu(false)}
        onDeleted={goBack}
        onLinks={() => { setMenu(false); setTimeout(() => setLinksOpen(true), 350) }}
        onFind={() => { setMenu(false); setTimeout(() => setFindOpen(true), 350) }}
      />
      <ChatFind visible={findOpen} onClose={() => setFindOpen(false)} messages={thread.messages} onPick={jumpTo} />
      <ChatMessageActions
        threadId={id}
        messageId={actionsFor}
        onClose={() => setActionsFor(null)}
        onBranched={newId => { setActionsFor(null); setTimeout(() => router.push({ pathname: '/chat/[id]', params: { id: newId } }), 350) }}
      />
    </KeyboardAvoidingView>
  )
}

/** What the list draws: a message, or the mark before a day's first. */
type Row =
  | { kind: 'day'; key: string; ts: number }
  | { kind: 'message'; key: string; message: Message; last: boolean }

function DayMark({ ts }: { ts: number }) {
  const s = useStyles()
  return <Text variant="caption" tone="subtle" style={s.day} accessibilityRole="header">{dayLabel(ts)}</Text>
}

const NO_LINKS: LinkedItem[] = []
const NO_TASKS: BackgroundTask[] = []
const NO_QUEUE: QueuedMessage[] = []

/** The chat a background sub-agent writes, if it has one. */
function subagentChat(task: BackgroundTask): string | null {
  if (task.kind !== 'agent' || !task.toolId) return null
  const all = useThreads.getState().threads
  for (const c of Object.values(all)) if (c.parentId && c.toolId === task.toolId) return c.id
  return null
}

/**
 * One message. Kept from re-rendering while another message streams: a chat's snapshot changes on
 * every chunk, but only the message being written (and the last one's live state) needs drawing.
 */
const Item = memo(function Item({ message, source, thread, last, toolCalls, onOpenChild, onActions, onJump }: {
  message: Message
  /** The message it answers. */
  source?: Message
  thread: Thread
  last: boolean
  toolCalls: ToolCalls
  onOpenChild: (id: string) => void
  onActions: (m: Message) => void
  onJump: (messageId: string) => void
}) {
  const store = useThreads.getState()
  return (
    <ChatMessage
      message={message}
      source={source}
      onJump={onJump}
      thread={thread}
      last={last}
      toolCalls={toolCalls}
      onResolveApproval={(i, allow) => store.resolveApproval(thread.id, message.id, i, allow)}
      onAnswerQuestion={(i, answers) => store.answerQuestion(thread.id, message.id, i, answers)}
      onOpenChild={onOpenChild}
      onActions={thread.parentId ? undefined : onActions}
    />
  )
}, (a, b) => a.message === b.message && a.source === b.source && a.last === b.last && a.toolCalls === b.toolCalls && a.thread.agent === b.thread.agent
  && (!b.last || a.thread.status === b.thread.status))

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  content: { paddingHorizontal: edge.start, paddingTop: space[2], paddingBottom: space[4], gap: space[5] },
  emptyContent: { flexGrow: 1, justifyContent: 'center' },
  head: { gap: space[3] },
  center: { alignSelf: 'center' },
  day: { alignSelf: 'center' },
  list: { flex: 1 },
  jump: { position: 'absolute', left: 0, right: 0, bottom: space[2], flexDirection: 'row', justifyContent: 'center' },
  title: { alignItems: 'center', minHeight: height.row, justifyContent: 'center' },
  headerButtons: { flexDirection: 'row', alignItems: 'center' },
  composer: { paddingHorizontal: edge.fill, paddingTop: space[1] },
  note: { paddingVertical: space[1] },
}))
