import { useState } from 'react'
import { Platform, Pressable, TextInput, View, type StyleProp, type ViewStyle } from 'react-native'
import { Search, X } from 'lucide-react-native'
import { makeStyles, space, touch, useTheme } from '@/theme'
import { haptic } from './haptics'

export interface SearchFieldProps {
  value: string
  onChangeText: (text: string) => void
  /** Read out as the field's name, and shown while it is empty. */
  label: string
  style?: StyleProp<ViewStyle>
}

/**
 * A one-line search box: the Inset Well with a magnifier, a clear button once something is typed,
 * and the keyboard's own Search key. Filtering happens as you type; there is nothing to submit.
 */
export function SearchField({ value, onChangeText, label, style }: SearchFieldProps) {
  const t = useTheme()
  const s = useStyles()
  const [focused, setFocused] = useState(false)
  return (
    <View style={[s.box, focused && s.focused, style]}>
      <Search size={18} strokeWidth={1.85} color={t.colors.fgSubtle} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={t.colors.fgFaint}
        selectionColor={t.colors.accent}
        cursorColor={t.colors.accent}
        keyboardAppearance={t.dark ? 'dark' : 'light'}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="never"
        maxFontSizeMultiplier={1.6}
        style={[s.input, Platform.OS === 'web' && s.web]}
      />
      {value
        ? (
            <Pressable
              onPress={() => { haptic('select'); onChangeText('') }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              style={s.clear}
            >
              <X size={16} strokeWidth={2.25} color={t.colors.fgSubtle} />
            </Pressable>
          )
        : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: touch.min,
    paddingHorizontal: space[3],
    borderRadius: t.radius.md,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: t.colors.lineSoft,
    backgroundColor: t.colors.bgInset,
  },
  focused: { borderColor: t.colors.accent },
  input: { flex: 1, minWidth: 0, paddingVertical: space[2], color: t.colors.fg, fontSize: t.fontSize.body, ...t.fonts.regular },
  web: { outlineStyle: 'none' } as object,
  clear: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: t.colors.bgActive },
}))
