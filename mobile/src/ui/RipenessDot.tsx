import { useEffect, useId, useRef } from 'react'
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import Svg, { Circle, Defs, Mask, Path, Rect } from 'react-native-svg'
import type { Thread, ThreadStatus } from '~/types/chat'
import { useT } from '@/i18n'
import { easeInOut, easeOut, motion, useReducedMotion, useTheme, type Colors } from '@/theme'

/**
 * Mango's status mark, the desktop's `ui/RipenessDot.vue`: a small fruit whose colour and fill say how ripe a chat is.
 * Open (and queued, idle, archived) is a hollow gray one, working is half full and breathes, waiting is full and
 * yellow (needs you), failed full and red. Settled leaves the fruit behind: a green disc with a check cut out of it,
 * so the ground shows through.
 */
/** `idle`: someone with nothing to do right now (an Orchestrator persona between jobs). */
export type DotStatus = ThreadStatus | 'archived' | 'idle'

/** What the dot shows for a thread: archived wins, otherwise the run status (as the sidebar passes it). */
export const dotStatus = (t: Pick<Thread, 'status' | 'archived'>): DotStatus => (t.archived ? 'archived' : t.status)

const BODY = 'M6.6 1.6c2.6.3 4.1 2.6 3.7 5.1-.4 2.4-2.4 3.9-4.6 3.7C3.3 10.2 1.6 8.3 1.8 6c.3-2.6 2.3-4.6 4.8-4.4Z'
const LEAF = 'M6.9 1.9c.3-.9 1.1-1.5 2.2-1.5-.2 1-1 1.6-2.2 1.5Z'

/** Colour and fill line per status: `level` is the y of the fill line on the 12-unit grid (12 empty, 0 full). */
const HOLLOW = { c: 'ripeIdle', level: 12, leaf: 'ripeIdle' } as const
const look: Record<DotStatus, { c: keyof Colors; level: number; leaf: keyof Colors }> = {
  idle: HOLLOW,
  archived: HOLLOW,
  queued: HOLLOW,
  working: HOLLOW,
  running: { c: 'ripeRunning', level: 6, leaf: 'leaf' },
  waiting: { c: 'ripeWaiting', level: 0, leaf: 'leaf' },
  done: { c: 'ripeDone', level: 0, leaf: 'ripeDone' },
  error: { c: 'ripeError', level: 0, leaf: 'ripeError' },
}

export interface RipenessDotProps {
  status: DotStatus
  /** Points; 16 by default, in the 18pt column of a row. */
  size?: number
  /** Read out instead of the status (`shell.status`, the desktop's words). */
  label?: string
  /** Kept for the rows that pass it: a result nobody has looked at makes the chat's name strong, the dot stays the same. */
  unseen?: boolean
  /** Kept for the rows that pass it: an open chat is a hollow fruit now, not a deeper one. */
  deep?: boolean
  style?: StyleProp<ViewStyle>
}

export function RipenessDot({ status, size = 16, label, style }: RipenessDotProps) {
  const t = useTheme()
  const tr = useT()
  const reduced = useReducedMotion()
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const l = look[status]
  const color = t.colors[l.c]

  // The fill line, in grid units. Moving it is the ripening: 420ms, or a breathing loop while running.
  const level = useRef(new Animated.Value(l.level)).current
  useEffect(() => {
    level.stopAnimation()
    if (status === 'running' && !reduced) {
      const half = 900
      const loop = Animated.loop(Animated.sequence([
        Animated.timing(level, { toValue: 4, duration: half, easing: easeInOut, useNativeDriver: true }),
        Animated.timing(level, { toValue: 8, duration: half, easing: easeInOut, useNativeDriver: true }),
      ]))
      Animated.timing(level, { toValue: 8, duration: motion.med, easing: easeOut, useNativeDriver: true }).start(({ finished }) => {
        if (finished) loop.start()
      })
      return () => loop.stop()
    }
    Animated.timing(level, { toValue: l.level, duration: reduced ? 0 : motion.slow, easing: easeOut, useNativeDriver: true }).start()
    return undefined
  }, [status, reduced, l.level, level])

  // Settling swaps the fruit for the green disc; the disc fades in.
  const doneIn = useRef(new Animated.Value(status === 'done' ? 1 : 0)).current
  useEffect(() => {
    if (status !== 'done') { doneIn.setValue(0); return }
    Animated.timing(doneIn, { toValue: 1, duration: reduced ? 0 : motion.med, easing: easeOut, useNativeDriver: true }).start()
  }, [status, reduced, doneIn])

  const unit = size / 12
  // Clip by moving a window down to the fill line while moving the fruit back up by the same
  // amount: the flesh shows only below the line, and both moves run on the native driver.
  const windowY = Animated.multiply(level, unit)
  const fruitY = Animated.multiply(level, -unit)

  return (
    <View
      style={[{ width: size, height: size }, styles.box, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label ?? tr(`shell.status.${status}`)}
    >
      {status === 'done' ? (
        <Animated.View style={{ opacity: doneIn }}>
          <Svg width={size} height={size} viewBox="0 0 12 12">
            <Defs>
              <Mask id={`m${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="12" height="12">
                <Rect width="12" height="12" fill="#fff" />
                <Path d="M3.6 6.2 5.3 7.9 8.5 4.4" fill="none" stroke="#000" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
              </Mask>
            </Defs>
            <Circle cx="6" cy="6" r="5.2" fill={color} mask={`url(#m${id})`} />
          </Svg>
        </Animated.View>
      ) : (
        <>
          <Svg width={size} height={size} viewBox="0 0 12 12" style={StyleSheet.absoluteFill}>
            <Path d={BODY} fill="none" stroke={color} strokeWidth={1.2} />
          </Svg>
          <Animated.View style={[StyleSheet.absoluteFill, styles.clip, { transform: [{ translateY: windowY }] }]}>
            <Animated.View style={{ transform: [{ translateY: fruitY }] }}>
              <Svg width={size} height={size} viewBox="0 0 12 12">
                <Path d={BODY} fill={color} stroke={color} strokeWidth={1.2} />
              </Svg>
            </Animated.View>
          </Animated.View>
          <Svg width={size} height={size} viewBox="0 0 12 12" style={StyleSheet.absoluteFill}>
            <Path d={LEAF} fill={t.colors[l.leaf]} />
          </Svg>
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { position: 'relative', flexShrink: 0 },
  clip: { overflow: 'hidden' },
})
