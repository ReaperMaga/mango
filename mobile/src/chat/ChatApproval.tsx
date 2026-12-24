import { ScrollView, View } from 'react-native'
import type { Part } from '~/types/chat'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, Text, edge, line } from '@/ui'
import { approvalReason, askTitle } from './texts'

export type ApprovalPart = Extract<Part, { type: 'approval' }>

export interface ChatApprovalProps {
  part: ApprovalPart
  /** "Claude Code", "Codex": who asks, when the part has no title of its own. */
  agentName: string
  /** Allow once (true) or deny (false). The haptic is played here. */
  onResolve: (allow: boolean) => void
}

/** What the agent may not do without you (the desktop's `ChatApproval.vue`): a card that asks while it is open, one quiet line once it is settled. */
export function ChatApproval({ part, agentName, onResolve }: ChatApprovalProps) {
  const tr = useT()
  const s = useStyles()

  if (part.state !== 'pending') {
    const allowed = part.state === 'allowed'
    const rules = part.state === 'cancelled' ? [] : part.rules ?? []
    const said = part.state === 'cancelled'
      ? tr('chat.notAnswered')
      : rules.length
        ? tr(part.added ? 'chat.approval.savedRule' : allowed ? 'chat.approval.byRule' : 'chat.approval.deniedByRule')
        : tr(allowed ? 'chat.approval.allowed' : 'chat.approval.denied')
    return (
      <Text variant="caption" tone="subtle" selectable style={s.done}>
        {said}
        {rules.map((r, i) => (
          <Text key={r.id} variant="caption" tone="subtle">
            {i ? ', ' : ' '}
            <Text variant={r.kind === 'search' ? 'caption' : 'mono'} tone="muted">{r.kind === 'search' ? tr('rules.anySearch') : r.text}</Text>
          </Text>
        ))}
      </Text>
    )
  }

  const title = part.title ? askTitle(part.title) : tr('chat.approval.wants.run', { agent: agentName })
  return (
    <View style={s.card} role="group" accessibilityLabel={title}>
      <Text variant="label" style={s.title}>{title}</Text>
      {part.command
        ? (
            <ScrollView style={s.cmd} contentContainerStyle={s.cmdText} nestedScrollEnabled>
              <Text variant="code" selectable>{part.command}</Text>
            </ScrollView>
          )
        : null}
      {part.reason ? <Text variant="bodySm" tone="muted" selectable style={s.reason}>{approvalReason(part.reason)}</Text> : null}
      <View style={s.acts}>
        <Button label={tr('chat.approval.deny')} haptic="warning" onPress={() => onResolve(false)} />
        <Button label={tr('chat.approval.allow')} variant="primary" haptic="success" onPress={() => onResolve(true)} />
      </View>
    </View>
  )
}

const PAD = edge.fill - line.box
const useStyles = makeStyles(t => ({
  // From 8 to 8, its text on the text edge.
  card: {
    marginVertical: space[2],
    marginHorizontal: -edge.fill,
    paddingVertical: space[3],
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    overflow: 'hidden',
  },
  title: { paddingHorizontal: PAD },
  // Machine text cut into the card from side to side: no box inside the box.
  cmd: { flexGrow: 0, maxHeight: 200, marginTop: space[2], backgroundColor: t.colors.bgInset },
  cmdText: { paddingVertical: space[2], paddingHorizontal: PAD },
  reason: { marginTop: space[2], paddingHorizontal: PAD },
  acts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space[2], marginTop: space[3], paddingHorizontal: PAD },
  done: { paddingVertical: space[1] },
}))
