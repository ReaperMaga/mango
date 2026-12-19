import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native'
import type { LucideProps } from 'lucide-react-native'
import { easeOut, makeStyles, motion, useReducedMotion, useTheme, withAlpha } from '@/theme'
import { Text } from './Text'
import { haptic } from './haptics'

export interface SwipeAction {
  key: string
  label: string
  icon: ComponentType<LucideProps>
  /** `done`: the settled green wash. `neutral`: the quiet wash for everything else. */
  tone?: 'done' | 'neutral'
  onPress: () => void
}

/** Each action's width (pt); a 44pt target on every side. */
export const ACTION_WIDTH = 84
/** A swipe this far past the open position runs the first action by itself. */
const FULL = 56
/** Past this much horizontal travel, and clearly more across than down, a drag is a swipe and not a scroll. */
const START = 10

/** Only one row stays open: a row that opens shuts the one before it. */
const open: { current: { close: () => void } | null } = { current: null }

/**
 * A row that slides left to show its actions, as an iOS list does. Drag it open and tap an action,
 * or drag all the way for the first one; tapping the row, or another row opening, shuts it. A row
 * with no actions is just its children. The children must be opaque (`background`): the actions
 * sit behind them. Screen readers get the same actions as accessibility actions on the row itself
 * (the child names them), so nothing depends on the gesture.
 */
export function SwipeRow({ actions, background, children }: { actions: readonly SwipeAction[]; background?: string; children: ReactNode }) {
  const t = useTheme()
  const s = useStyles()
  const reduced = useReducedMotion()
  const x = useRef(new Animated.Value(0)).current
  const at = useRef(0)
  const from = useRef(0)
  const [shown, setShown] = useState(false)
  // While a drag goes on, and a moment after it, the row below cannot be pressed: letting go over a row is not a tap on it.
  const [dragging, setDragging] = useState(false)
  const quiet = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reveal = actions.length * ACTION_WIDTH
  const live = useRef({ reveal, actions, reduced })
  live.current = { reveal, actions, reduced }
  const self = useRef({ close: () => {} }).current

  useEffect(() => {
    const id = x.addListener(({ value }) => { at.current = value })
    return () => x.removeListener(id)
  }, [x])

  const snap = useCallback((to: number) => {
    const isOpen = to !== 0
    setShown(isOpen)
    if (isOpen) {
      if (open.current && open.current !== self) open.current.close()
      open.current = self
    } else if (open.current === self) {
      open.current = null
    }
    Animated.timing(x, { toValue: to, duration: live.current.reduced ? 0 : motion.med, easing: easeOut, useNativeDriver: true }).start()
  }, [x, self])
  self.close = () => snap(0)

  // A row that goes away (or loses its actions) while open takes its place in the "one open" slot with it.
  useEffect(() => () => { if (open.current === self) open.current = null }, [self])
  useEffect(() => { if (!actions.length && shown) snap(0) }, [actions.length, shown, snap])
  useEffect(() => () => { if (quiet.current) clearTimeout(quiet.current) }, [])
  const endDrag = useCallback(() => {
    if (quiet.current) clearTimeout(quiet.current)
    quiet.current = setTimeout(() => setDragging(false), 150)
  }, [])

  const pan = useMemo(() => PanResponder.create({
    // The capture phase: the row inside is a button that would otherwise keep the touch for its press.
    onMoveShouldSetPanResponderCapture: (_e, g) => live.current.reveal > 0 && Math.abs(g.dx) > START && Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
    onPanResponderGrant: () => {
      from.current = at.current
      if (quiet.current) clearTimeout(quiet.current)
      setDragging(true)
    },
    onPanResponderMove: (_e, g) => {
      const r = live.current.reveal
      x.setValue(Math.min(0, Math.max(-(r + FULL + 24), from.current + g.dx)))
    },
    onPanResponderRelease: (_e, g) => {
      endDrag()
      const { reveal: r, actions: list } = live.current
      const now = from.current + g.dx
      if (now < -(r + FULL) && list[0]) {
        snap(0)
        haptic('select')
        list[0].onPress()
        return
      }
      // Open when dragged past the middle, or flicked left; shut when flicked right.
      snap(g.vx < -0.4 || (now < -r / 2 && g.vx < 0.4) ? -r : 0)
    },
    onPanResponderTerminate: () => {
      endDrag()
      snap(from.current !== 0 ? -live.current.reveal : 0)
    },
  }), [x, snap, endDrag])

  if (!actions.length) return <>{children}</>

  const washOf = (tone: SwipeAction['tone']) => (tone === 'done' ? withAlpha(t.colors.ripeDone, 0.2) : t.colors.bgActive)
  const inkOf = (tone: SwipeAction['tone']) => (tone === 'done' ? t.colors.ripeDoneFg : t.colors.fgMuted)

  return (
    <View style={s.wrap}>
      <View style={[s.actions, { width: reveal }]} pointerEvents={shown ? 'auto' : 'none'} aria-hidden={!shown} importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}>
        {actions.map((a) => {
          const Icon = a.icon
          return (
            <Pressable
              key={a.key}
              onPress={() => { haptic('select'); snap(0); a.onPress() }}
              accessibilityRole="button"
              accessibilityLabel={a.label}
              focusable={shown}
              style={({ pressed }) => [s.action, { width: ACTION_WIDTH, backgroundColor: washOf(a.tone) }, pressed && s.pressed]}
            >
              <Icon size={20} strokeWidth={1.85} color={inkOf(a.tone)} />
              <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: inkOf(a.tone) }}>{a.label}</Text>
            </Pressable>
          )
        })}
      </View>
      <Animated.View style={[background ? { backgroundColor: background } : s.panel, { transform: [{ translateX: x }] }]} {...pan.panHandlers}>
        {children}
        {shown || dragging ? <Pressable style={StyleSheet.absoluteFill} onPress={() => { if (shown) snap(0) }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /> : null}
      </Animated.View>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  panel: { backgroundColor: t.colors.bgPanel, backgroundImage: t.paint.island },
  wrap: { overflow: 'hidden' },
  actions: { position: 'absolute', top: 0, right: 0, bottom: 0, flexDirection: 'row' },
  action: { alignItems: 'center', justifyContent: 'center', gap: 4 },
  pressed: { opacity: 0.7 },
}))
