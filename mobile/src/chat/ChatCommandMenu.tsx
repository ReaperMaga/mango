import { useEffect, useRef } from 'react'
import { Animated, Pressable, ScrollView, View } from 'react-native'
import { useT } from '@/i18n'
import { easeOut, makeStyles, motion, space, useReducedMotion, useTheme } from '@/theme'
import { edge, height, line, Text } from '@/ui'
import { nameParts, type CommandMatch } from './commands'

export interface ChatCommandMenuProps {
  matches: readonly CommandMatch[]
  /** What follows the slash, for drawing the matched characters. */
  query: string
  agentName: string
  onPick: (match: CommandMatch) => void
}

/** Under four rows: the cut-off one says that the list scrolls. */
const MAX_HEIGHT = height.row2 * 3.7

/**
 * The slash command list over the composer (the desktop's `ChatCommandMenu.vue`): a menu, so Raised with the floating
 * shadow; a row per command with its name, the typed part in the accent's ink, and what it does. The composer owns the
 * text; this shows the matches and reports a tap. It stands in the flow above the composer, so every row stays inside a
 * view that receives touches.
 */
export function ChatCommandMenu({ matches, query, agentName, onPick }: ChatCommandMenuProps) {
  const s = useStyles()
  const tr = useT()
  const reduced = useReducedMotion()
  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current
  useEffect(() => {
    if (reduced) return
    Animated.timing(enter, { toValue: 1, duration: motion.fast, easing: easeOut, useNativeDriver: true }).start()
  }, [enter, reduced])

  const lift = { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }
  return (
    <Animated.View style={[s.menu, lift]} accessibilityLabel={tr('chat.commands.list', { agent: agentName })}>
      {matches.length
        ? (
            <ScrollView style={{ maxHeight: MAX_HEIGHT }} contentContainerStyle={s.list} keyboardShouldPersistTaps="always">
              {matches.map(m => <Row key={m.command.name} match={m} query={query} onPick={onPick} />)}
            </ScrollView>
          )
        : <Text variant="caption" tone="subtle" style={s.empty} accessibilityLiveRegion="polite">{tr('m.composer.noCommand', { agent: agentName, query })}</Text>}
    </Animated.View>
  )
}

function Row({ match, query, onPick }: { match: CommandMatch; query: string; onPick: (m: CommandMatch) => void }) {
  const t = useTheme()
  const s = useStyles()
  const c = match.command
  return (
    <Pressable
      onPress={() => onPick(match)}
      accessibilityRole="button"
      accessibilityLabel={`/${c.name}${c.mango ? ', Mango' : ''}`}
      accessibilityHint={c.description}
      style={({ pressed }) => [s.row, pressed && s.pressed]}
    >
      <View style={s.head}>
        <Text variant="label" numberOfLines={1} style={s.name}>
          /
          {nameParts(match, query).map((p, i) => (p.hit ? <Text key={i} variant="label" tone="accent">{p.text}</Text> : p.text))}
        </Text>
        <Text variant="caption" tone="subtle" numberOfLines={1} style={s.args}>{c.argumentHint ?? ''}</Text>
        {c.mango ? <Text variant="caption" tone="subtle">Mango</Text> : null}
      </View>
      {c.description ? <Text variant="caption" tone="subtle" numberOfLines={2}>{c.description}</Text> : null}
    </Pressable>
  )
}

const useStyles = makeStyles(t => ({
  menu: {
    marginBottom: space[2],
    backgroundColor: t.colors.bgRaised,
    borderWidth: line.box,
    borderColor: t.colors.line,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    boxShadow: t.shadow.pop,
    overflow: 'hidden',
  },
  list: { paddingVertical: space[1], paddingHorizontal: space[1] },
  row: {
    minHeight: height.row,
    justifyContent: 'center',
    paddingVertical: space[2],
    paddingHorizontal: edge.start - edge.fill - line.box - space[1],
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
  },
  pressed: { backgroundColor: t.colors.bgHover },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
  name: { flexShrink: 0, maxWidth: '60%' },
  args: { flex: 1, minWidth: 0 },
  empty: { paddingVertical: space[3], paddingHorizontal: edge.start - edge.fill - line.box },
}))
