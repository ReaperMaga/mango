import { useEffect, useRef } from 'react'
import { AccessibilityInfo, Animated, Pressable, View } from 'react-native'
import { easeOut, makeStyles, motion, space, touch, useReducedMotion } from '@/theme'
import { Text } from './Text'
import { haptic } from './haptics'

export interface UndoBarProps {
  message: string
  onUndo: () => void
}

/**
 * A short message with one way back, lifted off the canvas (Raised, the Pop shadow: it floats over
 * the list): what was just done to a chat, and Undo. It comes up over 220ms and is read out by
 * screen readers as it appears. The one who shows it decides how long it stays.
 */
export function UndoBar({ message, onUndo }: UndoBarProps) {
  const s = useStyles()
  const reduced = useReducedMotion()
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current

  useEffect(() => {
    if (!reduced) Animated.timing(v, { toValue: 1, duration: motion.med, easing: easeOut, useNativeDriver: true }).start()
    AccessibilityInfo.announceForAccessibility(`${message}. Undo available.`)
    // Once, when the bar appears: a new message is a new bar (the host keys it).
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Animated.View
      style={[s.bar, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }]}
      accessibilityLiveRegion="polite"
    >
      <Text variant="bodySm" numberOfLines={1} style={s.message}>{message}</Text>
      <Pressable
        onPress={() => { haptic('select'); onUndo() }}
        accessibilityRole="button"
        accessibilityLabel="Undo"
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        style={({ pressed }) => [s.undo, pressed && s.pressed]}
      >
        <Text variant="label" tone="accent">Undo</Text>
      </Pressable>
    </Animated.View>
  )
}

const useStyles = makeStyles(t => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: touch.min + 8,
    paddingLeft: space[4],
    paddingRight: space[2],
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgRaised,
    boxShadow: t.shadow.pop,
  },
  message: { flex: 1, minWidth: 0 },
  undo: { minHeight: touch.min, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: t.radius.md },
  pressed: { backgroundColor: t.colors.bgActive },
}))
