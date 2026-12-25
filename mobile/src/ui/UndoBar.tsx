import { useEffect, useRef } from 'react'
import { AccessibilityInfo, Animated, Pressable, View } from 'react-native'
import { useT } from '@/i18n'
import { easeOut, makeStyles, motion, space, useReducedMotion } from '@/theme'
import { Text } from './Text'
import { haptic } from './haptics'
import { edge, height, line } from './metrics'

export interface UndoBarProps {
  message: string
  onUndo: () => void
}

/**
 * A short message with one way back, lifted off the canvas (Raised, the Pop shadow: it floats over
 * the list): what was just done to a chat, and Undo. It comes up from below and is read out by
 * screen readers as it appears. The one who shows it decides how long it stays.
 */
export function UndoBar({ message, onUndo }: UndoBarProps) {
  const s = useStyles()
  const tr = useT()
  const reduced = useReducedMotion()
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current

  useEffect(() => {
    if (!reduced) Animated.timing(v, { toValue: 1, duration: motion.med, easing: easeOut, useNativeDriver: true }).start()
    AccessibilityInfo.announceForAccessibility(`${message}. ${tr('m.kit.undoReady')}`)
    // Once, when the bar appears: a new message is a new bar (the host keys it).
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Animated.View
      style={[s.bar, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }]}
      accessibilityLiveRegion="polite"
    >
      {/* Two lines: in German and Russian what was done may follow a long name. */}
      <Text variant="bodySm" numberOfLines={2} style={s.message}>{message}</Text>
      <Pressable
        onPress={() => { haptic('select'); onUndo() }}
        accessibilityRole="button"
        accessibilityLabel={tr('m.kit.undo')}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        style={({ pressed }) => [s.undo, pressed && s.pressed]}
      >
        <Text variant="bodySm" tone="accent">{tr('m.kit.undo')}</Text>
      </Pressable>
    </Animated.View>
  )
}

const useStyles = makeStyles(t => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: height.row + 8,
    paddingLeft: edge.start,
    paddingRight: space[2],
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgRaised,
    boxShadow: t.shadow.pop,
  },
  message: { flex: 1, minWidth: 0, paddingVertical: space[2] },
  undo: { minHeight: height.row, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: t.radius.sm },
  pressed: { backgroundColor: t.colors.bgActive },
}))
