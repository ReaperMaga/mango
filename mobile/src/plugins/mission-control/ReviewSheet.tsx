import { useStrings } from '@/state/strings'
import { useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useRouter } from 'expo-router'
import { missionControlChat } from './navigation'
import { Check, Send } from 'lucide-react-native'
import { AGENTS, type Thread } from '~/types/chat'
import { ChatMarkdown } from '@/chat/ChatMarkdown'
import { ChatChanges } from '@/chat/ChatChanges'
import { useThreads } from '@/state/threads'
import { makeStyles, space } from '@/theme'
import { Banner, Button, ButtonRow, Sheet, Text, TextField } from '@/ui'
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
  const tr = useStrings()
  const s = useStyles()
  const current = useThreads(st => canReview(st, chat))
  const exists = useThreads(st => !!st.byId(chat.id))
  const result = useMemo(() => reviewContent(chat), [chat])
  const open = () => {
    onClose()
    // Allow the native sheet to close before pushing another screen.
    setTimeout(() => router.push(missionControlChat(chat.id)), 350)
  }
  return (
    <Sheet visible size="large" scroll={false} title={tr('Review')} onClose={onClose}
      action={remaining ? <Button label={tr('Skip') + ' · ' + remaining} size="sm" variant="ghost" onPress={onNext} /> : null}>
      <ScrollView key={chat.id} contentContainerStyle={s.body} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <View style={s.heading}>
          <Text variant="title" accessibilityRole="header">{chat.title}</Text>
          <Text variant="caption" tone="subtle">{project} · {place} · {AGENTS[chat.agent].name}</Text>
        </View>
        {!current
          ? <Banner message={tr(exists ? 'This chat changed during review. Open it to see the latest messages.' : 'This chat was deleted.')} />
          : <>
              {result.prompt ? <Text style={s.prompt} numberOfLines={3} variant="bodySm" tone="muted">{result.prompt}</Text> : null}
              {result.text
                ? <ChatMarkdown text={result.text} />
                : <Text variant="bodySm" tone="muted">{tr('The last reply had no text.')}</Text>}
              {result.truncated ? <Text variant="caption" tone="subtle">{tr('Open the chat to read the rest.')}</Text> : null}
              <ChatChanges message={chat.messages.at(-1)!} thread={chat} onNavigate={onClose} />
              <ReviewActions chat={chat} offline={offline} onNext={onNext} />
            </>}
        {exists ? <Button label={tr('Open chat')} variant="ghost" onPress={open} /> : null}
      </ScrollView>
    </Sheet>
  )
}

function ReviewActions({ chat, offline, onNext }: { chat: Thread; offline: boolean; onNext: () => void }) {
  const tr = useStrings()
  const [replying, setReplying] = useState(false)
  const draft = useThreads(st => st.drafts[chat.id] ?? '')
  const queued = useThreads(st => !!st.queue[chat.id]?.length)
  function act(action: 'read' | 'settle' | 'reply') {
    if (finishReview(useThreads.getState(), chat, action)) onNext()
  }
  if (replying) {
    return (
      <>
        <TextField label={tr('Reply to') + ' ' + AGENTS[chat.agent].name} multiline autoFocus value={draft}
          onChangeText={value => useThreads.getState().setDraft(chat.id, value)}
          hint={tr(offline ? 'Reconnect to send your reply.' : 'Unsent text stays in the chat draft.')} />
        <ButtonRow>
          <Button label={tr('Send reply')} icon={Send} variant="primary" disabled={!draft.trim() || offline || queued} onPress={() => act('reply')} />
          <Button label={tr('Back')} variant="ghost" onPress={() => setReplying(false)} />
        </ButtonRow>
      </>
    )
  }
  return (
    <>
      <ButtonRow>
        <Button label={tr('Mark read')} size="sm" variant="primary" onPress={() => act('read')} />
        {!queued ? <Button label={tr('Reply')} size="sm" onPress={() => setReplying(true)} /> : null}
        {chat.status !== 'done' ? <Button label={tr('Settle')} size="sm" icon={Check} variant="ghost" onPress={() => act('settle')} /> : null}
      </ButtonRow>
      {queued ? <Text variant="caption" tone="subtle">{tr('Open the chat to review queued messages.')}</Text> : null}
    </>
  )
}

const useStyles = makeStyles(t => ({
  body: { padding: space[4], gap: space[4] },
  heading: { gap: space[1] },
  prompt: { padding: space[3], backgroundColor: t.colors.bgInset, borderRadius: t.radius.md },
  files: { gap: space[2] },
  file: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  path: { flex: 1 },
}))
