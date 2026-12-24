import { useEffect, useRef } from 'react'
import { Animated, View, type StyleProp, type ViewStyle } from 'react-native'
import { easeInOut, makeStyles, useReducedMotion, type Colors } from '@/theme'
import { Text, type TextTone } from './Text'

export type StatusTone = 'good' | 'warn' | 'bad' | 'busy' | 'idle'

export interface StatusProps {
  /** One or two words: "Signed in", "Not installed", "Running". */
  label: string
  tone?: StatusTone
  style?: StyleProp<ViewStyle>
}

const look: Record<StatusTone, [mark: keyof Colors, ink: TextTone]> = {
  good: ['ripeDone', 'done'],
  warn: ['ripeWaiting', 'waiting'],
  bad: ['ripeError', 'error'],
  busy: ['ripeRunning', 'running'],
  idle: ['ripeIdle', 'subtle'],
}

/** A state in a word or two with a small dot in its colour (the desktop's `UiStatus`). Never a filled badge. */
export function Status({ label, tone = 'idle', style }: StatusProps) {
  const s = useStyles()
  const reduced = useReducedMotion()
  const breath = useRef(new Animated.Value(1)).current
  const breathes = tone === 'busy' && !reduced
  useEffect(() => {
    if (!breathes) { breath.setValue(1); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(breath, { toValue: 0.35, duration: 800, easing: easeInOut, useNativeDriver: true }),
      Animated.timing(breath, { toValue: 1, duration: 800, easing: easeInOut, useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [breathes, breath])
  const [mark, ink] = look[tone]
  return (
    <View style={[s.wrap, style]} accessible accessibilityLabel={label}>
      <Animated.View style={[s.dot, s[mark as 'ripeIdle'], { opacity: breath }]} />
      <Text variant="caption" tone={ink} numberOfLines={1} style={s.word}>{label}</Text>
    </View>
  )
}

const DOT = 6
const useStyles = makeStyles(t => ({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  word: { flexShrink: 1 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  ripeIdle: { backgroundColor: t.colors.ripeIdle },
  ripeRunning: { backgroundColor: t.colors.ripeRunning },
  ripeWaiting: { backgroundColor: t.colors.ripeWaiting },
  ripeDone: { backgroundColor: t.colors.ripeDone },
  ripeError: { backgroundColor: t.colors.ripeError },
}))
