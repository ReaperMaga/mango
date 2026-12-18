import { useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useRouter } from 'expo-router'
import { missionControlChat } from './navigation'
import { Check, Send } from 'lucide-react-native'
import { AGENTS, type Thread } from '~/types/chat'
import { ChatMarkdown } from '@/chat/ChatMarkdown'
import { footprintLabel, totals } from '@/chat/changes'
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
    <Sheet visible size="large" scroll={false} title="Review" onClose={onClose}
      action={remaining ? <Button label={`Skip · ${remaining} left`} size="sm" variant="ghost" onPress={onNext} /> : null}>
      <ScrollView key={chat.id} contentContainerStyle={s.body} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <View style={s.heading}>
          <Text variant="title" accessibilityRole="header">{chat.title}</Text>
          <Text variant="caption" tone="subtle">{project} · {place} · {AGENTS[chat.agent].name}</Text>
        </View>
        {!current
          ? <Banner message={exists ? 'This chat changed during review. Open it to see the latest messages.' : 'This chat was deleted.'} />
          : <>
              {result.prompt ? <Text style={s.prompt} numberOfLines={3} variant="bodySm" tone="muted">{result.prompt}</Text> : null}
              {result.text
                ? <ChatMarkdown text={result.text} />
                : <Text variant="bodySm" tone="muted">The last reply had no text.</Text>}
              {result.truncated ? <Text variant="caption" tone="subtle">Open the chat to read the rest.</Text> : null}
              {result.files.length ? (
                <View style={s.files}>
                  <Text variant="captionStrong" tone="muted">{footprintLabel({ files: result.files.length, ...totals(result.files) })}</Text>
                  {result.files.map(file => (
                    <View key={file.path} style={s.file}>
                      <Text variant="monoSm" numberOfLines={1} ellipsizeMode="middle" style={s.path}>{file.path}</Text>
                      <Text variant="caption" tone="done" tabular>+{file.add}</Text>
                      <Text variant="caption" tone="error" tabular>−{file.del}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
              <ReviewActions chat={chat} offline={offline} onNext={onNext} />
            </>}
        {exists ? <Button label="Open chat" variant="ghost" onPress={open} /> : null}
      </ScrollView>
    </Sheet>
  )
}

function ReviewActions({ chat, offline, onNext }: { chat: Thread; offline: boolean; onNext: () => void }) {
  const [replying, setReplying] = useState(false)
  const draft = useThreads(st => st.drafts[chat.id] ?? '')
  const queued = useThreads(st => !!st.queue[chat.id]?.length)
  function act(action: 'read' | 'settle' | 'reply') {
    if (finishReview(useThreads.getState(), chat, action)) onNext()
  }
  if (replying) {
    return (
      <>
        <TextField label={`Reply to ${AGENTS[chat.agent].name}`} multiline autoFocus value={draft}
          onChangeText={value => useThreads.getState().setDraft(chat.id, value)}
          hint={offline ? 'Reconnect to send your reply.' : 'Unsent text stays in the chat draft.'} />
        <ButtonRow>
          <Button label="Send reply" icon={Send} variant="primary" disabled={!draft.trim() || offline || queued} onPress={() => act('reply')} />
          <Button label="Back" variant="ghost" onPress={() => setReplying(false)} />
        </ButtonRow>
      </>
    )
  }
  return (
    <>
      <ButtonRow>
        <Button label="Mark read" size="sm" variant="primary" onPress={() => act('read')} />
        {!queued ? <Button label="Reply" size="sm" onPress={() => setReplying(true)} /> : null}
        {chat.status !== 'done' ? <Button label="Settle" size="sm" icon={Check} variant="ghost" onPress={() => act('settle')} /> : null}
      </ButtonRow>
      {queued ? <Text variant="caption" tone="subtle">Open the chat to review queued messages.</Text> : null}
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
