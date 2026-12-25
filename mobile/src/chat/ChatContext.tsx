import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import type { ContextUsage } from '~/types/chat'
import { contextLevel, contextPercent, formatTokens } from '~/agents/context'
import { useT, type Translate } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, edge, haptic, height, icon, Level, ListRow, ListSection, Sheet, Spinner, Text, type TextTone } from '@/ui'
import { MAX_CONTROL_TEXT } from '@/ui/metrics'
import { contextPart } from './texts'

/**
 * How full a chat's context window is (the Context menu of the desktop's `ChatRunMenu.vue`): in the model's sheet, in the
 * composer too once it runs short, and a sheet with what takes the room (when the CLI says) and a way to compact the conversation.
 */

type Fullness = ReturnType<typeof contextLevel>
const LEVEL_TONE: Record<Fullness, TextTone> = { ok: 'subtle', high: 'running', full: 'error' }
const LEVEL_BAR = { ok: 'ok', high: 'short', full: 'out' } as const

/** What there is to say before the first reading. */
const waiting = (tr: Translate, agent: string, pending?: boolean) => tr(pending ? 'chat.context.reading' : 'chat.context.noReading', { agent })

/** "84k of 200k", or what is in use where the window's size is not known. */
const total = (tr: Translate, u: ContextUsage) => (u.max
  ? tr('chat.context.of', { used: formatTokens(u.used), max: formatTokens(u.max) })
  : tr('chat.context.tokens', { used: formatTokens(u.used) }))

/** "42% context". */
const share = (tr: Translate, u: ContextUsage) => {
  const pct = contextPercent(u)
  return pct === null ? total(tr, u) : tr('chat.context.share', { pct })
}

const spoken = (tr: Translate, u: ContextUsage | null, agent: string, pending?: boolean) => {
  if (!u) return tr('chat.context.labelEmpty', { text: waiting(tr, agent, pending) })
  const pct = contextPercent(u)
  return pct === null
    ? tr('chat.context.labelUsed', { used: formatTokens(u.used) })
    : tr('chat.context.labelFull', { pct, total: total(tr, u) })
}

/** In the composer once the window runs short: how full it is, in the status ink of that. Until then the model's sheet says it. */
export function ContextButton({ usage, agentName, onPress }: { usage: ContextUsage; agentName: string; onPress: () => void }) {
  const tr = useT()
  const s = useStyles()
  const pct = contextPercent(usage)
  return (
    <Pressable
      onPress={() => { haptic('select'); onPress() }}
      hitSlop={{ top: SLOP, bottom: SLOP }}
      accessibilityRole="button"
      accessibilityLabel={spoken(tr, usage, agentName)}
      style={({ pressed }) => [s.button, pressed && s.pressed]}
    >
      <Text variant="caption" tone={LEVEL_TONE[contextLevel(usage)]} tabular numberOfLines={1} maxFontSizeMultiplier={MAX_CONTROL_TEXT}>
        {pct === null ? formatTokens(usage.used) : tr('m.usage.percent', { n: pct })}
      </Text>
    </Pressable>
  )
}

export function ChatContextSheet({ visible, onClose, usage, pending, agentName, running, onCompact, extra }: {
  visible: boolean
  onClose: () => void
  usage: ContextUsage | null
  /** The reading is being asked from the CLI. */
  pending?: boolean
  agentName: string
  /** A turn runs: compacting waits until it is done. */
  running: boolean
  onCompact: () => void
  /** More under the context window: the agent's plan limits (the screen reads them; this stays presentational). */
  extra?: ReactNode
}) {
  const tr = useT()
  return (
    <Sheet visible={visible} onClose={onClose} title={tr('chat.context.name')}>
      {usage
        ? <Reading usage={usage} agentName={agentName} running={running} onCompact={() => { onClose(); onCompact() }} />
        : <Waiting text={waiting(tr, agentName, pending)} pending={pending} />}
      {extra}
    </Sheet>
  )
}

function Waiting({ text, pending }: { text: string; pending?: boolean }) {
  const s = useStyles()
  return (
    <View style={s.waiting} accessibilityLiveRegion="polite">
      {pending ? <View style={s.spinner}><Spinner /></View> : null}
      <Text variant="bodySm" tone="muted" style={s.grow}>{text}</Text>
    </View>
  )
}

function Reading({ usage, agentName, running, onCompact }: { usage: ContextUsage; agentName: string; running: boolean; onCompact: () => void }) {
  const tr = useT()
  const s = useStyles()
  const pct = contextPercent(usage)
  const level = contextLevel(usage)
  // What is in use, then the room kept for compacting: free space is what the bar leaves.
  const parts = (usage.parts ?? []).filter(p => p.kind !== 'free' && p.tokens > 0)
  const note = running && !usage.parts?.length && usage.max
    ? tr('chat.context.partial')
    : usage.compactAt
      ? tr('chat.context.compactsAt', { agent: agentName, tokens: formatTokens(usage.compactAt) })
      : tr('chat.context.compactsFull', { agent: agentName })
  return (
    <>
      <View style={s.full} accessible accessibilityLabel={spoken(tr, usage, agentName)}>
        <View style={s.line}>
          <Text variant="bodySm" tone={level === 'ok' ? 'fg' : LEVEL_TONE[level]} tabular style={s.lead}>{share(tr, usage)}</Text>
          {pct !== null ? <Text variant="caption" tone="subtle" tabular>{total(tr, usage)}</Text> : null}
        </View>
        {pct !== null ? <Level label={tr('chat.context.name')} percent={pct} tone={LEVEL_BAR[level]} /> : null}
      </View>
      {parts.length
        ? (
            <ListSection line={false}>
              {parts.map(p => (
                <View key={p.id} accessible accessibilityLabel={`${contextPart(p.label)}, ${tr('chat.context.tokens', { used: formatTokens(p.tokens) })}`}>
                  <ListRow title={contextPart(p.label)} titleTone={p.kind === 'used' ? 'fg' : 'muted'} detail={formatTokens(p.tokens)} />
                </View>
              ))}
            </ListSection>
          )
        : null}
      <View style={s.compact}>
        <Text variant="caption" tone="subtle">{note}</Text>
        <Button
          label={tr('chat.context.compactName')}
          block
          disabled={running}
          accessibilityHint={tr(running ? 'chat.context.compactWait' : 'chat.context.compactHint')}
          onPress={onCompact}
        />
        <Text variant="caption" tone="subtle">{tr(running ? 'chat.context.compactWait' : 'chat.context.compactHint')}</Text>
      </View>
    </>
  )
}

const SLOP = (height.row - height.small) / 2
const useStyles = makeStyles(t => ({
  button: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: height.row,
    minHeight: height.small,
    paddingHorizontal: space[2],
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
  },
  pressed: { backgroundColor: t.colors.bgHover },
  waiting: { flexDirection: 'row', gap: edge.text - edge.start - icon.size, paddingVertical: space[2], paddingBottom: space[4] },
  spinner: { width: icon.size, height: t.type.bodySm.lineHeight, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  full: { gap: space[2], paddingVertical: space[2] },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space[2] },
  lead: { flexGrow: 1 },
  compact: { gap: space[2], paddingTop: space[2], paddingBottom: space[4] },
}))
