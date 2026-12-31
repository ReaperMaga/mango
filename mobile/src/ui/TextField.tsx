import { useState, type ComponentRef, type ComponentType, type ReactNode, type Ref } from 'react'
import { Platform, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native'
import type { LucideProps } from 'lucide-react-native'
import { makeStyles, useTheme } from '@/theme'
import { Field } from './Field'
import { useBox } from './box'
import { height, icon, MAX_TEXT } from './metrics'

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  /** Above the control. Also its accessibility label. */
  label?: string
  /** A quiet word after the label: "Optional". */
  note?: string
  /** One line under the control. Replaced by `error` when there is one. */
  hint?: string
  error?: string | null
  /** Hosts, paths, keys and branches are machine text: mono. */
  mono?: boolean
  /** With `multiline`: room for a page of text from the start. */
  tall?: boolean
  /** Before the text, in the box. */
  icon?: ComponentType<LucideProps>
  /** After the text, in the box: a small icon button, or a unit. */
  trailing?: ReactNode
  style?: StyleProp<ViewStyle>
  ref?: Ref<ComponentRef<typeof TextInput>>
}

/** The one text field (the desktop's `UiInput` and `UiTextarea` in a `UiField`). */
export function TextField({ label, note, hint, error, mono, tall, icon: Icon, trailing, style, multiline, editable, onFocus, onBlur, ref, ...input }: TextFieldProps) {
  const t = useTheme()
  const s = useStyles()
  const [focused, setFocused] = useState(false)
  const box = useBox({ focused, invalid: !!error, disabled: editable === false })
  return (
    <Field label={label} note={note} hint={hint} error={error} style={style}>
      <View style={[box, multiline && s.area]}>
        {Icon ? <Icon size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} /> : null}
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          aria-invalid={error ? true : undefined}
          placeholderTextColor={t.colors.fgSubtle}
          selectionColor={t.colors.accent}
          cursorColor={t.colors.accent}
          keyboardAppearance={t.dark ? 'dark' : 'light'}
          maxFontSizeMultiplier={MAX_TEXT}
          multiline={multiline}
          editable={editable}
          {...input}
          onFocus={(e) => { setFocused(true); onFocus?.(e) }}
          onBlur={(e) => { setFocused(false); onBlur?.(e) }}
          style={[s.input, mono && s.mono, multiline && s.multi, multiline && tall && s.tall, Platform.OS === 'web' && s.web]}
        />
        {trailing}
      </View>
    </Field>
  )
}

const useStyles = makeStyles(t => ({
  // The whole box is the field: the text's own padding makes its target 44pt high. No line height: iOS drops the text in its line.
  input: { flex: 1, minWidth: 0, minHeight: height.row - 2, paddingVertical: 9, paddingHorizontal: 0, color: t.colors.fg, ...t.fonts.regular, fontSize: t.type.bodySm.fontSize },
  mono: { ...t.fonts.mono, fontSize: t.type.code.fontSize },
  area: { alignItems: 'flex-start' },
  multi: { minHeight: 96, textAlignVertical: 'top' },
  tall: { minHeight: 200 },
  /** The browser's own focus outline: the box shows focus. */
  web: { outlineStyle: 'none' } as object,
}))
