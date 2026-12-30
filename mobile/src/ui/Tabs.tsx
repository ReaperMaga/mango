import { useEffect, useRef, type ComponentType } from 'react'
import { Pressable, ScrollView, View, type ScrollViewInstance, type StyleProp, type ViewStyle } from 'react-native'
import type { LucideProps } from 'lucide-react-native'
import { makeStyles, useTheme } from '@/theme'
import { Text } from './Text'
import { haptic } from './haptics'
import { edge, height, icon, MAX_CONTROL_TEXT } from './metrics'

export interface TabOption<V extends string> {
  value: V
  label: string
  /** Quiet, after the name: "Changes 9". */
  count?: number
  icon?: ComponentType<LucideProps>
}

export interface TabsProps<V extends string> {
  tabs: readonly TabOption<V>[]
  value: V
  onChange: (value: V) => void
  /** Read out as the strip's name. */
  label: string
  /** Keep short filters in view on a narrow board, wrapping instead of scrolling. */
  wrap?: boolean
  style?: StyleProp<ViewStyle>
}

/**
 * Text tabs in a bar (the desktop's `m-tab`): no underline, the chosen one filled. The first name starts at 16. More
 * than fit scroll sideways, and the chosen one is kept in view.
 */
export function Tabs<V extends string>({ tabs, value, onChange, label, wrap, style }: TabsProps<V>) {
  const t = useTheme()
  const s = useStyles()
  const scroller = useRef<ScrollViewInstance>(null)
  const spots = useRef(new Map<V, { x: number; w: number }>())
  const width = useRef(0)
  const center = (v: V, animated: boolean) => {
    const at = spots.current.get(v)
    if (at && width.current) scroller.current?.scrollTo({ x: Math.max(0, at.x + at.w / 2 - width.current / 2), animated })
  }
  useEffect(() => { center(value, false) }, [value])
  const items = tabs.map((tab) => {
    const on = tab.value === value
    const Icon = tab.icon
    return (
      <Pressable
        key={tab.value}
        onLayout={wrap ? undefined : (e) => { spots.current.set(tab.value, { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width }); if (on) center(tab.value, false) }}
        onPress={() => {
          if (on) return
          haptic('select')
          onChange(tab.value)
        }}
        hitSlop={wrap ? undefined : { top: (height.row - height.small) / 2, bottom: (height.row - height.small) / 2 }}
        accessibilityRole="tab"
        accessibilityLabel={tab.count === undefined ? tab.label : `${tab.label}, ${tab.count}`}
        accessibilityState={{ selected: on }}
        style={({ pressed }) => [s.tab, wrap && s.compact, pressed && s.pressed, on && s.on]}
      >
        {Icon ? <Icon size={icon.size} strokeWidth={icon.stroke} color={on ? t.colors.fg : t.colors.fgSubtle} /> : null}
        <Text variant={wrap ? 'captionStrong' : 'bodySm'} tone={on ? 'fg' : 'muted'} numberOfLines={1} maxFontSizeMultiplier={MAX_CONTROL_TEXT}>{tab.label}</Text>
        {tab.count === undefined ? null : <Text variant={wrap ? 'caption' : 'bodySm'} tone={on ? 'muted' : 'subtle'} tabular maxFontSizeMultiplier={MAX_CONTROL_TEXT}>{String(tab.count)}</Text>}
      </Pressable>
    )
  })
  if (wrap) return <View style={[s.strip, s.wrap, style]} role="tablist" accessibilityLabel={label}>{items}</View>
  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[s.scroll, style]}
      contentContainerStyle={s.strip}
      keyboardShouldPersistTaps="handled"
      onLayout={(e) => { width.current = e.nativeEvent.layout.width; center(value, false) }}
      role="tablist"
      accessibilityLabel={label}
    >
      {items}
    </ScrollView>
  )
}

const useStyles = makeStyles(t => ({
  scroll: { flexGrow: 1, flexShrink: 1 },
  strip: { alignItems: 'center', minHeight: height.row, paddingHorizontal: edge.fill, gap: 2 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  compact: { gap: 3, paddingHorizontal: 2, minHeight: height.row, flexGrow: 1 },
  tab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: height.small, minWidth: height.row, paddingHorizontal: edge.start - edge.fill, borderRadius: t.radius.sm, borderCurve: 'continuous' },
  pressed: { backgroundColor: t.colors.bgHover },
  on: { backgroundColor: t.colors.bgActive },
}))
