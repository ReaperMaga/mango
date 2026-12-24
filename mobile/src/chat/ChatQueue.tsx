import { ScrollView } from 'react-native'
import { Clock, X } from 'lucide-react-native'
import { isCommand } from '~/utils/replies'
import type { QueuedMessage } from '@/state/threads'
import { useT } from '@/i18n'
import { useTheme } from '@/theme'
import { Button, height, icon, IconButton, Text } from '@/ui'
import { ComposerRow } from './ComposerRow'
import { clockOf } from './time'

/** Three and a half rows: the cut-off one says that the list scrolls, and the conversation keeps its room. */
const MAX = height.row * 3.5

/**
 * The messages waiting for the turn to end, a line each (the desktop's `ChatQueue.vue`). One can go into the running
 * turn (`steerable`), a command cannot; one that is already in the chat only waits for its turn and is not listed.
 */
export function ChatQueue({ queue, steerable, onSteer, onRemove }: {
  queue: readonly QueuedMessage[]
  steerable: boolean
  onSteer: (id: string) => void
  onRemove: (id: string) => void
}) {
  const t = useTheme()
  const tr = useT()
  const waiting = queue.filter(q => !q.shown)
  if (!waiting.length) return null
  // Steer now and its time would leave the message no room beside them: the time is read out with the message then.
  const steers = (q: QueuedMessage) => steerable && !isCommand(q.text)
  return (
    <ScrollView style={{ maxHeight: MAX, flexGrow: 0 }} keyboardShouldPersistTaps="handled" nestedScrollEnabled accessibilityLabel={tr('chat.queue.label')}>
      {waiting.map(q => (
        <ComposerRow
          key={q.id}
          leading={<Clock size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
          end={(
            <>
              {q.attachments.length ? <Text variant="caption" tone="subtle" tabular>{tr('chat.queue.attached', { n: q.attachments.length })}</Text> : null}
              {q.queuedAt && !steers(q)
                ? <Text variant="caption" tone="subtle" tabular accessibilityLabel={tr('chat.queue.written', { time: clockOf(q.queuedAt) })}>{clockOf(q.queuedAt)}</Text>
                : null}
              {steers(q)
                ? <Button label={tr('chat.queue.steer')} size="sm" variant="ghost" accessibilityHint={tr('chat.queue.toTurn')} onPress={() => onSteer(q.id)} />
                : null}
              <IconButton icon={X} size="sm" edge="end" label={tr('chat.queue.remove')} onPress={() => onRemove(q.id)} />
            </>
          )}
        >
          <Text
            variant="bodySm"
            numberOfLines={1}
            accessibilityLabel={q.queuedAt && steers(q) ? `${q.text || tr('chat.attachment')}, ${tr('chat.queue.written', { time: clockOf(q.queuedAt) })}` : undefined}
          >
            {q.text || tr('chat.attachment')}
          </Text>
        </ComposerRow>
      ))}
    </ScrollView>
  )
}
