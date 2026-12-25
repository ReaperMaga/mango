import { useMemo, useRef, useState } from 'react'
import { ScrollView, View, type ScrollViewInstance } from 'react-native'
import { useRouter } from 'expo-router'
import { AGENTS, type Thread } from '~/types/chat'
import { ChatChanges } from '@/chat/ChatChanges'
import { ChatMarkdown } from '@/chat/ChatMarkdown'
import { chatTitle } from '@/chat/texts'
import { useT } from '@/i18n'
import { useThreads } from '@/state/threads'
import { makeStyles, space } from '@/theme'
import { Banner, Button, ButtonRow, Sheet, Text, TextField, edge, line } from '@/ui'
import { missionControlChat } from './navigation'
import { canReview, finishReview, reviewContent } from './review'

/** One sheet for the whole pass. Changing the chat resets the scroll position and the reply controls. */
export function ReviewSheet({ chat, project, place, remaining, offline, onNext, onClose }: {
  chat: Thread
  project: string
  place: string
  remaining: number
  offline: boolean
  onNext: () => void
  onClose: () => void
}) {
  const router = useRouter()
  const tr = useT()
  const s = useStyles()
  const current = useThreads(st => canReview(st, chat))
  const exists = useThreads(st => !!st.byId(chat.id))
  const queued = useThreads(st => !!st.queue[chat.id]?.length)
  const result = useMemo(() => reviewContent(chat), [chat])
  /** The chat whose reply is being written. */
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const replying = current && replyTo === chat.id
  const scroller = useRef<ScrollViewInstance>(null)
  const agent = AGENTS[chat.agent].name
  const open = () => {
    onClose()
    // Allow the native sheet to close before pushing another screen.
    setTimeout(() => router.push(missionControlChat(chat.id)), 350)
  }
  const act = (action: 'read' | 'settle' | 'reply') => {
    if (finishReview(useThreads.getState(), chat, action)) onNext()
  }

  return (
    <Sheet
      visible
      size="large"
      scroll={false}
      title={tr('m.mission.reviewTitle')}
      onClose={onClose}
      action={remaining ? <Button label={`${tr('m.mission.skip')} · ${remaining}`} size="sm" variant="ghost" onPress={onNext} /> : null}
    >
      <ScrollView ref={scroller} key={chat.id} style={s.scroll} contentContainerStyle={s.body} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <View style={s.heading}>
          <Text variant="headline" accessibilityRole="header">{chatTitle(chat.title)}</Text>
          <Text variant="caption" tone="subtle">{[project, place, agent].filter(Boolean).join(' · ')}</Text>
        </View>
        {current
          ? (
              <>
                {result.prompt
                  ? (
                      <View style={s.prompt}>
                        <Text variant="caption" tone="subtle">{tr('chat.message.you')}</Text>
                        <Text variant="bodySm" tone="muted" numberOfLines={3}>{result.prompt}</Text>
                      </View>
                    )
                  : null}
                {result.text ? <ChatMarkdown text={result.text} /> : <Text variant="bodySm" tone="muted">{tr('m.mission.emptyReply')}</Text>}
                {result.truncated ? <Text variant="caption" tone="subtle">{tr('m.mission.readRest')}</Text> : null}
                <ChatChanges message={chat.messages.at(-1)!} thread={chat} onNavigate={onClose} />
                {queued ? <Text variant="caption" tone="subtle">{tr('m.mission.queued')}</Text> : null}
              </>
            )
          : <Banner message={tr(exists ? 'm.mission.changedMeanwhile' : 'm.mission.deleted')} />}
        {replying
          ? <ReplyForm chat={chat} agent={agent} offline={offline} queued={queued} onSend={() => act('reply')} onBack={() => setReplyTo(null)} onShown={() => scroller.current?.scrollToEnd({ animated: false })} />
          : exists ? <Button label={tr('runUI.chat')} variant={current ? 'ghost' : 'primary'} edge={current ? 'start' : undefined} onPress={open} /> : null}
      </ScrollView>
      {current && !replying
        ? (
            <ButtonRow style={s.foot}>
              {chat.status !== 'done' ? <Button label={tr('shell.chat.markSettled')} variant="ghost" onPress={() => act('settle')} /> : null}
              {queued ? null : <Button label={tr('chat.message.reply')} onPress={() => setReplyTo(chat.id)} />}
              <Button label={tr('m.mission.markRead')} variant="primary" onPress={() => act('read')} />
            </ButtonRow>
          )
        : null}
    </Sheet>
  )
}

/** The chat's own draft: what is typed here stays there until it is sent. */
function ReplyForm({ chat, agent, offline, queued, onSend, onBack, onShown }: {
  chat: Thread
  agent: string
  offline: boolean
  queued: boolean
  onSend: () => void
  onBack: () => void
  /** It has its height: the sheet scrolls to it, or its buttons open below the edge. */
  onShown: () => void
}) {
  const tr = useT()
  const s = useStyles()
  const draft = useThreads(st => st.drafts[chat.id] ?? '')
  return (
    <View style={s.reply} onLayout={onShown}>
      <TextField
        label={tr('m.mission.replyTo', { name: agent })}
        multiline
        autoFocus
        value={draft}
        onChangeText={value => useThreads.getState().setDraft(chat.id, value)}
        hint={tr(offline ? 'm.mission.reconnectToReply' : 'm.mission.draftStays')}
      />
      <ButtonRow style={s.end}>
        <Button label={tr('common.actions.back')} variant="ghost" onPress={onBack} />
        <Button label={tr('m.mission.sendReply')} variant="primary" disabled={!draft.trim() || offline || queued} onPress={onSend} />
      </ButtonRow>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  scroll: { flex: 1 },
  body: { paddingHorizontal: edge.start, paddingTop: space[1], paddingBottom: space[6], gap: space[4] },
  heading: { gap: space[1] },
  prompt: { gap: space[1] },
  reply: { gap: space[3] },
  end: { justifyContent: 'flex-end' },
  foot: {
    justifyContent: 'flex-end',
    paddingHorizontal: edge.start,
    paddingVertical: space[3],
    borderTopWidth: line.hair,
    borderTopColor: t.colors.lineSoft,
  },
}))
