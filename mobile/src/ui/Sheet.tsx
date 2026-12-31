import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from 'lucide-react-native'
import { useT } from '@/i18n'
import { easeOut, makeStyles, motion, space, useReducedMotion, useTheme } from '@/theme'
import { Text } from './Text'
import { IconButton } from './IconButton'
import { ListGround } from './List'
import { edge, Gutter, InList, line } from './metrics'
import { useSheetKeyboard } from './useSheetKeyboard'

/** How long a sheet takes to go. iOS shows no second one, and no picker, before that. */
export const SHEET_GONE = 350

export interface SheetProps {
  visible: boolean
  /** Called on the close button, a tap on the scrim, a swipe down, or the system back gesture. */
  onClose: () => void
  title?: string
  /** Something at the right of the title row, before the close button (a Done button). */
  action?: ReactNode
  /**
   * `auto` (the default): a bottom sheet as tall as its content (up to 90% of the screen), for
   * pickers and short tasks. `large`: iOS's own page sheet, for longer tasks; elsewhere the same
   * bottom sheet at full height.
   */
  size?: 'auto' | 'large'
  /** Content scrolls inside the sheet when it runs tall; pass false for content with its own list. */
  scroll?: boolean
  /** Read out for the close button and the scrim instead of "Close". */
  closeLabel?: string
  children: ReactNode
}

/** The space around a sheet's content: lists run past it to the sheet's edges. */
const GUTTER = { side: edge.start, top: 0 }
const NONE = { side: 0, top: 0 }

/**
 * Mango's floating layer on the phone, where the desktop uses menus and dialogs: Raised ground,
 * 10pt top corners, the Pop shadow over the scrim. It rises on the decelerating ease
 * and follows a downward drag. No new native dependency: React Native's Modal and Animated.
 */
export function Sheet(props: SheetProps) {
  const Kind = props.size === 'large' && Platform.OS === 'ios' ? PageSheet : BottomSheet
  return <InList.Provider value={false}><Kind {...props} /></InList.Provider>
}

function PageSheet({ visible, onClose, title, action, scroll = true, closeLabel, children }: SheetProps) {
  const s = useStyles()
  const insets = useSafeAreaInsets()
  return (
    <ListGround.Provider value="raised">
      <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} allowSwipeDismissal>
        <View style={s.page}>
          <Head title={title} action={action} onClose={onClose} closeLabel={closeLabel} />
          {scroll
            ? <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + space[4] }]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets><Gutter.Provider value={GUTTER}>{children}</Gutter.Provider></ScrollView>
            : <View style={[s.fill, { paddingBottom: insets.bottom }]}><Gutter.Provider value={NONE}>{children}</Gutter.Provider></View>}
        </View>
      </Modal>
    </ListGround.Provider>
  )
}

function BottomSheet({ visible, onClose, title, action, size = 'auto', scroll = true, closeLabel, children }: SheetProps) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const reduced = useReducedMotion()
  const keyboard = useSheetKeyboard()
  const [shown, setShown] = useState(visible)
  const y = useRef(new Animated.Value(height)).current
  const fade = useRef(new Animated.Value(0)).current

  useEffect(() => {
    const d = reduced ? 0 : motion.med
    if (visible) {
      setShown(true)
      y.setValue(height)
      Animated.parallel([
        Animated.timing(y, { toValue: 0, duration: d, easing: easeOut, useNativeDriver: true }),
        Animated.timing(fade, { toValue: 1, duration: d, easing: easeOut, useNativeDriver: true }),
      ]).start()
    } else if (shown) {
      Animated.parallel([
        Animated.timing(y, { toValue: height, duration: d, easing: easeOut, useNativeDriver: true }),
        Animated.timing(fade, { toValue: 0, duration: d, easing: easeOut, useNativeDriver: true }),
        // Opened again on its way out: it stays.
      ]).start(({ finished }) => { if (finished) setShown(false) })
    }
    // `shown` is what this effect produces, not an input to it.
  }, [visible, reduced, height, y, fade])

  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // Dragging the head pulls the sheet down; far enough (or fast enough) closes it.
  const drag = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => g.dy > 4 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 120 || g.vy > 1) closeRef.current()
      else Animated.timing(y, { toValue: 0, duration: motion.fast, easing: easeOut, useNativeDriver: true }).start()
    },
  })).current

  if (!shown) return null
  // A Modal does not move for the keyboard: the sheet rises above it and gives up that much height.
  const maxHeight = (size === 'large' ? height - insets.top - space[2] : height * 0.9) - keyboard

  return (
    <ListGround.Provider value="raised">
      <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim, opacity: fade }]}>
          <Pressable style={[StyleSheet.absoluteFill, Platform.OS === 'web' && s.web]} onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel ?? tr('common.actions.close')} />
        </Animated.View>
        <View style={[s.dock, keyboard > 0 && { paddingBottom: keyboard }]} pointerEvents="box-none">
          <Animated.View
            accessibilityViewIsModal
            style={[s.sheet, { maxHeight, transform: [{ translateY: y }] }, size === 'large' && { height: maxHeight }]}
          >
            <View {...drag.panHandlers}>
              <View style={s.grab}><View style={s.handle} /></View>
              <Head title={title} action={action} onClose={onClose} closeLabel={closeLabel} />
            </View>
            {scroll
              ? (
                  <ScrollView
                    style={s.scroll}
                    // Over the keyboard the home indicator is out of the way.
                    contentContainerStyle={[s.body, { paddingBottom: (keyboard > 0 ? 0 : insets.bottom) + space[4] }]}
                    keyboardShouldPersistTaps="handled"
                    bounces={false}
                  >
                    <Gutter.Provider value={GUTTER}>{children}</Gutter.Provider>
                  </ScrollView>
                )
              : <View style={[s.fill, { paddingBottom: insets.bottom }]}><Gutter.Provider value={NONE}>{children}</Gutter.Provider></View>}
          </Animated.View>
        </View>
      </Modal>
    </ListGround.Provider>
  )
}

function Head({ title, action, onClose, closeLabel }: { title?: string; action?: ReactNode; onClose: () => void; closeLabel?: string }) {
  const s = useStyles()
  const tr = useT()
  return (
    <View style={s.head}>
      <Text variant="chat" numberOfLines={action ? 2 : 1} style={s.title} accessibilityRole="header">{title ?? ''}</Text>
      {action ? <View>{action}</View> : null}
      <IconButton icon={X} label={closeLabel ?? tr('common.actions.close')} edge="end" onPress={onClose} />
    </View>
  )
}

const useStyles = makeStyles(t => ({
  dock: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: t.colors.bgRaised,
    borderTopLeftRadius: t.radius.lg,
    borderTopRightRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: line.hair,
    borderBottomWidth: 0,
    borderColor: t.colors.line,
    boxShadow: t.shadow.pop,
    overflow: 'hidden',
  },
  page: { flex: 1, backgroundColor: t.colors.bgRaised },
  grab: { alignItems: 'center', paddingTop: space[2], paddingBottom: 2 },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: t.colors.lineStrong },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 48, paddingHorizontal: edge.start },
  title: { flex: 1, ...t.fonts.medium },
  scroll: { flexGrow: 0 },
  // Loose parts of a sheet keep the gutter; lists run to its edges and part with their own hairline.
  body: { paddingHorizontal: edge.start },
  fill: { flex: 1 },
  /** An opened sheet puts the browser's focus on the scrim, whose outline would frame the screen. */
  web: { outlineStyle: 'none' } as object,
}))
