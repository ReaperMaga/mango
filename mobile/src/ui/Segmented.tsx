import type { ComponentType } from 'react'
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native'
import type { LucideProps } from 'lucide-react-native'
import { makeStyles, space, useTheme } from '@/theme'
import { Text } from './Text'
import { haptic } from './haptics'
import { height, icon, line, MAX_CONTROL_TEXT, useListInset } from './metrics'

export interface SegmentedOption<V extends string> {
  value: V
  label: string
  icon?: ComponentType<LucideProps>
  /** Shown, but can't be picked. */
  disabled?: boolean
}

export interface SegmentedProps<V extends string> {
  options: SegmentedOption<V>[]
  value: V
  onChange: (value: V) => void
  /** Read out as the group's name. */
  label: string
  style?: StyleProp<ViewStyle>
}

const PAD = 2

/**
 * Two to four short words to choose from (the desktop's `UiSegmented`): a field's box with the chosen one filled. Each
 * is as wide as its word and a share of what is left; words that do not fit beside the others go on a line below.
 */
export function Segmented<V extends string>({ options, value, onChange, label, style }: SegmentedProps<V>) {
  const t = useTheme()
  const s = useStyles()
  const listInset = useListInset()
  return (
    <View style={[s.track, listInset, style]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value
        const Icon = o.icon
        return (
          <Pressable
            key={o.value}
            onPress={() => {
              if (on) return
              haptic('select')
              onChange(o.value)
            }}
            disabled={o.disabled}
            hitSlop={{ top: PAD + line.box, bottom: PAD + line.box }}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ checked: on, disabled: !!o.disabled }}
            aria-checked={on}
            style={({ pressed }) => [s.seg, on && s.on, pressed && !on && s.pressed, o.disabled && s.off]}
          >
            {Icon ? <Icon size={icon.size} strokeWidth={icon.stroke} color={on ? t.colors.fg : t.colors.fgSubtle} /> : null}
            <Text variant="bodySm" tone={on ? 'fg' : 'muted'} numberOfLines={1} maxFontSizeMultiplier={MAX_CONTROL_TEXT} style={s.word}>{o.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  track: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    minHeight: height.row,
    padding: PAD,
    gap: PAD,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgInset,
  },
  seg: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    maxWidth: '100%',
    minHeight: height.row - 2 * (PAD + line.box),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    paddingHorizontal: 6,
    borderRadius: t.radius.xs,
    borderCurve: 'continuous',
  },
  word: { flexShrink: 1 },
  on: { backgroundColor: t.colors.bgActive },
  pressed: { backgroundColor: t.colors.bgHover },
  off: { opacity: 0.5 },
}))
