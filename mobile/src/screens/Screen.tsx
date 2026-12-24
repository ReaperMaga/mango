import type { ReactNode } from 'react'
import { Platform, Pressable, RefreshControl, ScrollView, type StyleProp, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { makeStyles, space, useTheme } from '@/theme'
import { edge, height, ListGround, Text } from '@/ui'
import { Gutter, MAX_CONTROL_TEXT } from '@/ui/metrics'
import { useAndroidKeyboard } from '@/ui/useAndroidKeyboard'

/** Home stands on the ground, every other screen lies on the sheet, a modal is raised. */
export type Ground = 'app' | 'canvas' | 'raised'

const TOP = space[2]
/** What the body keeps at its sides and top: a list breaks out of it, edge to edge. */
const GUTTER = { side: edge.start, top: TOP }

/**
 * A screen's scrolling body: 16pt at the sides for loose text, fields and buttons, lists edge to edge, room for the
 * home indicator. `contentInsetAdjustmentBehavior` lets an iOS large title collapse as it scrolls.
 */
export function ScreenScroll({ children, refreshing, onRefresh, ground, raised, style }: {
  children: ReactNode
  /** Pull to refresh, when given. */
  refreshing?: boolean
  onRefresh?: () => void
  /** What the screen stands on; the sheet by default. */
  ground?: Ground
  /** The same as `ground="raised"`. */
  raised?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const t = useTheme()
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const keyboard = useAndroidKeyboard()
  const on: Ground = ground ?? (raised ? 'raised' : 'canvas')
  return (
    <ScrollView
      style={[s.screen, s[on], keyboard > 0 && { marginBottom: keyboard }]}
      // On iOS the automatic inset adjustment already clears the home indicator.
      contentContainerStyle={[s.content, { paddingBottom: (Platform.OS === 'ios' ? 0 : insets.bottom) + space[8] }, style]}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      // The field being typed in stays above the iOS keyboard; on Android the margin does it.
      automaticallyAdjustKeyboardInsets
      refreshControl={onRefresh
        ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.colors.fgSubtle} colors={[t.colors.accent]} />
        : undefined}
    >
      <ListGround.Provider value={on}>
        <Gutter.Provider value={GUTTER}>{children}</Gutter.Provider>
      </ListGround.Provider>
    </ScrollView>
  )
}

/** A text button in a navigation bar, 44pt tall: "Cancel" is quiet, `strong` is the one that finishes ("Done"), in the accent's ink. */
export function HeaderButton({ label, onPress, strong, disabled }: { label: string; onPress: () => void; strong?: boolean; disabled?: boolean }) {
  const s = useStyles()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [s.headerButton, (pressed || disabled) && s.dim]}
    >
      <Text variant={strong ? 'label' : 'bodySm'} tone={strong ? 'accent' : 'muted'} maxFontSizeMultiplier={MAX_CONTROL_TEXT}>{label}</Text>
    </Pressable>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1 },
  app: { backgroundColor: t.colors.bgApp, backgroundImage: t.paint.app },
  canvas: { backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  raised: { backgroundColor: t.colors.bgRaised },
  content: { paddingHorizontal: edge.start, paddingTop: TOP, gap: space[4] },
  headerButton: { minHeight: height.row, justifyContent: 'center', paddingHorizontal: space[2] },
  dim: { opacity: 0.5 },
}))
