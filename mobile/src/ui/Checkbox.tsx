import type { ReactNode } from 'react'
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native'
import { Check, Minus } from 'lucide-react-native'
import { makeStyles, useTheme } from '@/theme'
import { Text } from './Text'
import { haptic } from './haptics'
import { edge, height, icon, line, useTextGrowth } from './metrics'

interface ChoiceProps {
  label: string
  /** A quiet sentence under it. */
  hint?: string
  /** Only the mark shows: the field beside it says what it is. The label is read out. */
  bare?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
}

export interface CheckboxProps extends ChoiceProps {
  value: boolean
  /** Some of what it stands for is ticked. */
  indeterminate?: boolean
  onChange: (on: boolean) => void
}

export interface RadioProps<V extends string> extends ChoiceProps {
  /** The one this radio stands for, and the one that is chosen. Radios of a set share a parent with the `radiogroup` role. */
  option: V
  value: V | null
  onChange: (value: V) => void
}

/** A box to tick, in a form (the desktop's `UiCheckbox`). On a settings row, on and off is a `ToggleRow`. */
export function Checkbox({ value, indeterminate = false, onChange, ...rest }: CheckboxProps) {
  const t = useTheme()
  const s = useStyles()
  const on = value || indeterminate
  const Mark = indeterminate ? Minus : Check
  return (
    <Choice {...rest} role="checkbox" checked={indeterminate ? 'mixed' : value} onPress={() => onChange(!value)}>
      <View style={[s.mark, s.box, on && s.boxOn]}>{on ? <Mark size={14} strokeWidth={3} color={t.colors.accentFg} /> : null}</View>
    </Choice>
  )
}

/** One of a set, for choices that need a sentence each (the desktop's `UiRadio`). Short ones are a `Segmented`, a longer list is a `Select`. */
export function Radio<V extends string>({ option, value, onChange, ...rest }: RadioProps<V>) {
  const s = useStyles()
  const on = option === value
  return (
    <Choice {...rest} role="radio" checked={on} onPress={() => { if (!on) onChange(option) }}>
      <View style={[s.mark, s.dot, on && s.dotOn]} />
    </Choice>
  )
}

/** The mark, its text, and the whole of it to press. */
function Choice({ label, hint, bare, disabled, style, role, checked, onPress, children }: ChoiceProps & {
  role: 'checkbox' | 'radio'
  checked: boolean | 'mixed'
  onPress: () => void
  children: ReactNode
}) {
  const t = useTheme()
  const s = useStyles()
  const first = t.type.bodySm.lineHeight * useTextGrowth()
  return (
    <Pressable
      onPress={() => { haptic('select'); onPress() }}
      disabled={disabled}
      hitSlop={bare ? { left: edge.start } : undefined}
      accessibilityRole={role}
      accessibilityLabel={hint ? `${label}, ${hint}` : label}
      accessibilityState={{ checked, disabled: !!disabled }}
      aria-checked={checked}
      style={({ pressed }) => [s.choice, bare && s.bare, { paddingVertical: Math.max(4, (height.row - t.type.bodySm.lineHeight) / 2) }, pressed && s.pressed, disabled && s.off, style]}
    >
      <View style={[s.lead, { height: first }]}>{children}</View>
      {bare
        ? null
        : (
            <View style={s.text}>
              <Text variant="bodySm">{label}</Text>
              {hint ? <Text variant="caption" tone="subtle">{hint}</Text> : null}
            </View>
          )}
    </Pressable>
  )
}

/** From the mark to its text, which stands on the text edge. */
const GAP = edge.text - edge.start - icon.size
const useStyles = makeStyles(t => ({
  choice: { flexDirection: 'row', gap: GAP, minHeight: height.row },
  bare: { width: icon.size + GAP },
  lead: { width: icon.size, justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  mark: { width: icon.size, height: icon.size, borderWidth: line.box, borderColor: t.colors.lineStrong },
  box: { alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.xs },
  boxOn: { borderColor: t.colors.accent, backgroundColor: t.colors.accent, backgroundImage: t.paint.accent },
  dot: { borderRadius: icon.size / 2 },
  dotOn: { borderWidth: 6, borderColor: t.colors.accent, backgroundColor: t.colors.accentFg },
  pressed: { opacity: 0.7 },
  off: { opacity: 0.5 },
}))
