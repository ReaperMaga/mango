import { useEffect, useState } from 'react'
import { View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Copy, GitFork, Pencil, Pin, PinOff, RefreshCw, Reply } from 'lucide-react-native'
import { formatLocale, useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, icon, ListRow, ListSection, Sheet, TextField, haptic } from '@/ui'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { isBusy, useThreads } from '@/state/threads'
import { readOnlyChat } from '@/state/threadModel'
import { plainText } from './find'

/**
 * What can be done with one message (the desktop's buttons under it): copy it, pin it, edit one of
 * yours and send it again, ask again for an answer, branch a new chat from it. Edit, ask again and
 * branch hand the earlier messages to a fresh agent session as text, as on the desktop.
 */
export function ChatMessageActions({ threadId, messageId, onClose, onBranched }: {
  threadId: string
  /** The message in question; null keeps the sheet away. */
  messageId: string | null
  onClose: () => void
  /** A branch was made: the new chat's id. */
  onBranched: (id: string) => void
}) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const thread = useThreads(st => st.threads[threadId] ?? null)
  const message = thread?.messages.find(m => m.id === messageId) ?? null
  const [mode, setMode] = useState<'menu' | 'edit' | 'again'>('menu')
  const [draft, setDraft] = useState('')

  useEffect(() => { setMode('menu'); setDraft(message ? plainText(message) : '') }, [messageId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!thread || !message) return <Sheet visible={false} onClose={onClose}>{null}</Sheet>
  const store = useThreads.getState()
  const busy = isBusy(thread)
  /** A sub-agent's chat is written by its parent's run only, and an Orchestrator team's chat by its run: nothing to edit or ask again there. */
  const writable = !readOnlyChat(thread) && !message.fromAgent
  const cuts = store.cutCount(threadId, message.id)
  const text = plainText(message)
  const user = message.role === 'user'
  const gray = (Icon: typeof Copy) => <Icon size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />

  const saveEdit = () => {
    if (!draft.trim() && !message.attachments?.length) return
    haptic('success')
    onClose()
    void store.editMessage(threadId, message.id, draft)
  }
  const again = () => {
    haptic('select')
    onClose()
    void store.regenerate(threadId, message.id)
  }

  const canReply = writable && !!(text.trim() || (user && message.attachments?.length))
  const sent = new Date(message.createdAt).toLocaleString(formatLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

  return (
    <Sheet visible onClose={onClose} title={mode === 'edit' ? tr('chat.message.edit') : `${tr(user ? 'chat.message.you' : 'chat.message.agent')} · ${sent}`}>
      {mode === 'edit'
        ? (
            <View style={s.body}>
              <TextField value={draft} onChangeText={setDraft} accessibilityLabel={tr('chat.message.edit')} multiline autoFocus hint={cuts > 1 ? tr('chat.message.replaces', { n: cuts - 1 }) : undefined} />
              <View style={s.acts}>
                <Button label={tr('common.actions.cancel')} variant="ghost" onPress={() => setMode('menu')} />
                <Button label={tr('chat.message.sendAgain')} variant="primary" disabled={!draft.trim() && !message.attachments?.length} onPress={saveEdit} />
              </View>
            </View>
          )
        : mode === 'again'
          ? (
              <ConfirmBox
                title={tr('m.chat.againTitle')}
                message={tr('m.chat.againBody', undefined, cuts - 1)}
                keepLabel={tr('m.chat.againKeep')}
                actionLabel={tr('chat.message.again')}
                onKeep={() => setMode('menu')}
                onConfirm={again}
              />
            )
          : (
              <ListSection footer={busy && writable ? tr('m.chat.actionsWait') : undefined}>
                {canReply
                  ? (
                      <ListRow
                        title={tr('chat.message.reply')}
                        leading={gray(Reply)}
                        accessory="none"
                        onPress={() => {
                          useThreads.setState(st => ({ replying: { ...st.replying, [threadId]: message.id } }))
                          onClose()
                        }}
                      />
                    )
                  : null}
                {text
                  ? (
                      <ListRow
                        title={tr('chat.message.copy')}
                        leading={gray(Copy)}
                        accessory="none"
                        onPress={() => { void Clipboard.setStringAsync(text).then(() => haptic('success')); onClose() }}
                      />
                    )
                  : null}
                {writable
                  ? (
                      <ListRow
                        title={tr(message.pinned ? 'chat.message.unpin' : 'chat.message.pin')}
                        leading={gray(message.pinned ? PinOff : Pin)}
                        accessory="none"
                        onPress={() => { haptic('select'); store.togglePin(threadId, message.id); onClose() }}
                      />
                    )
                  : null}
                {writable && user
                  ? <ListRow title={tr('chat.message.editAgain')} leading={gray(Pencil)} accessory="none" disabled={busy} onPress={() => setMode('edit')} />
                  : null}
                {writable && !user && !message.idle
                  ? (
                      <ListRow
                        title={tr('chat.message.again')}
                        subtitle={cuts > 1 ? tr('m.chat.againRemoves', undefined, cuts - 1) : undefined}
                        leading={gray(RefreshCw)}
                        accessory="none"
                        disabled={busy}
                        onPress={() => { if (cuts > 2) { haptic('warning'); setMode('again') } else again() }}
                      />
                    )
                  : null}
                {writable
                  ? (
                      <ListRow
                        title={tr('chat.message.branch')}
                        titleLines={2}
                        leading={gray(GitFork)}
                        accessory="none"
                        onPress={() => {
                          const made = store.branchFrom(threadId, message.id)
                          if (!made) return
                          haptic('success')
                          onClose()
                          onBranched(made.id)
                        }}
                      />
                    )
                  : null}
              </ListSection>
            )}
    </Sheet>
  )
}

const useStyles = makeStyles(() => ({
  body: { gap: space[4] },
  acts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space[2] },
}))
