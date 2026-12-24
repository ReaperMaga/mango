import { Reply, X } from 'lucide-react-native'
import type { Message } from '~/types/chat'
import { replyPreview } from '~/utils/replies'
import { useT } from '@/i18n'
import { useTheme } from '@/theme'
import { icon, IconButton, Text } from '@/ui'
import { ComposerRow } from './ComposerRow'

/** The message the next one answers (the desktop's `ChatReply.vue`): pressing it goes there, the cross lets it go. */
export function ChatReplyTo({ source, onJump, onCancel }: { source: Message; onJump: () => void; onCancel: () => void }) {
  const t = useTheme()
  const tr = useT()
  const who = tr(source.role === 'user' ? 'chat.message.you' : 'chat.message.agent')
  const said = replyPreview(source)
  return (
    <ComposerRow
      leading={<Reply size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
      onPress={onJump}
      label={`${tr('chat.message.reply')}: ${who}, ${said}`}
      hint={tr('chat.message.jumpToOriginal')}
      end={<IconButton icon={X} size="sm" edge="end" label={tr('chat.message.cancelReply')} onPress={onCancel} />}
    >
      <Text variant="bodySm" tone="muted" numberOfLines={1}>{who}  <Text variant="bodySm" tone="subtle">{said}</Text></Text>
    </ComposerRow>
  )
}
