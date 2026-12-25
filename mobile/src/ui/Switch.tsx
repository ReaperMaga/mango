import { useEffect, useRef } from 'react'
import { Animated, Pressable, View } from 'react-native'
import { easeOut, makeStyles, motion, useReducedMotion } from '@/theme'
import { haptic } from './haptics'
import { height } from './metrics'

const W = 42
const H = 26
const KNOB = 20
const PAD = (H - KNOB) / 2

/** The switch as it looks, for a row that is pressed as a whole (`ToggleRow`). */
export function SwitchMark({ value, disabled }: { value: boolean; disabled?: boolean }) {
  const s = useStyles()
  const reduced = useReducedMotion()
  const x = useRef(new Animated.Value(value ? 1 : 0)).current
  useEffect(() => {
    Animated.timing(x, { toValue: value ? 1 : 0, duration: reduced ? 0 : motion.med, easing: easeOut, useNativeDriver: true }).start()
  }, [value, reduced, x])
  return (
    <View style={[s.track, value && s.on, disabled && s.off]}>
      <Animated.View style={[s.knob, value && s.knobOn, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, W - KNOB - 2 * PAD] }) }] }]} />
    </View>
  )
}

/** On or off, at once (the desktop's `UiSwitch`). In a list use a `ToggleRow`, whose whole row is the target. */
export function Switch({ value, onChange, label, disabled }: { value: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <Pressable
      onPress={() => { haptic('select'); onChange(!value) }}
      disabled={disabled}
      hitSlop={{ top: (height.row - H) / 2, bottom: (height.row - H) / 2, left: 4, right: 4 }}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      aria-checked={value}
    >
      <SwitchMark value={value} disabled={disabled} />
    </Pressable>
  )
}

const useStyles = makeStyles(t => ({
  track: { width: W, height: H, padding: PAD, borderRadius: H / 2, backgroundColor: t.colors.line },
  on: { backgroundColor: t.colors.accent, backgroundImage: t.paint.accent },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: t.dark ? t.colors.fg : t.colors.bgCanvas },
  knobOn: { backgroundColor: t.colors.accentFg },
  off: { opacity: 0.5 },
}))
