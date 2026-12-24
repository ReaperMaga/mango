import { useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { replyPreview } from '~/utils/replies'
import type { Message } from '~/types/chat'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { ListRow, ListSection, SearchField, Sheet, Text } from '@/ui'
import { findMessages, pinnedMessages, type Found } from './find'

/** At most this many hits are listed; a longer list is a reason to type more. */
const MAX = 50

/**
 * Find in a chat (the desktop's find bar and message list): type to see the messages that say it, or
 * leave the field empty to see the pinned ones. A tap closes the sheet and jumps to that message.
 */
export function ChatFind({ visible, onClose, messages, onPick }: {
  visible: boolean
  onClose: () => void
  messages: readonly Message[]
  /** The message's position in the chat. */
  onPick: (index: number) => void
}) {
  const tr = useT()
  const s = useStyles()
  const [query, setQuery] = useState('')
  useEffect(() => { if (visible) setQuery('') }, [visible])
  const pinned = useMemo(() => pinnedMessages(messages), [messages])
  const hits = useMemo(() => findMessages(messages, query), [messages, query])
  const searching = !!query.trim()
  const list: Found[] = searching ? hits.slice(0, MAX) : pinned

  const asked = useMemo(() => messages.flatMap((message, index) => (message.role === 'user' && !message.fromAgent ? [{ message, index }] : [])), [messages])

  return (
    <Sheet visible={visible} onClose={onClose} title={tr('chat.pane.find')}>
      <View style={s.body}>
        <SearchField label={tr('chat.pane.find')} value={query} onChangeText={setQuery} autoFocus />
        {list.length
          ? (
              <ListSection
                title={searching ? tr('m.chat.matches', undefined, hits.length) : tr('chat.pane.pinned')}
                footer={searching && hits.length > MAX ? tr('m.chat.matchesFirst', { n: MAX }) : undefined}
                line={false}
              >
                {list.map(h => (
                  <ListRow
                    key={h.message.id}
                    title={tr(h.message.role === 'user' ? 'chat.message.you' : 'chat.message.agent')}
                    subtitle={searching ? h.snippet : replyPreview(h.message)}
                    subtitleLines={2}
                    accessory="none"
                    onPress={() => onPick(h.index)}
                  />
                ))}
              </ListSection>
            )
          : <Text variant="bodySm" tone="subtle" accessibilityLiveRegion="polite">{tr(searching ? 'chat.pane.noMatches' : 'm.chat.nothingPinned')}</Text>}
        {!searching && asked.length
          ? (
              <ListSection title={tr('m.chat.prompts')}>
                {asked.map(a => <ListRow key={a.message.id} title={replyPreview(a.message)} accessory="none" onPress={() => onPick(a.index)} />)}
              </ListSection>
            )
          : null}
      </View>
    </Sheet>
  )
}

const useStyles = makeStyles(() => ({
  body: { gap: space[3] },
}))
