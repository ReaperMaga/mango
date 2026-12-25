import { useState } from 'react'
import { Platform, TextInput, View, type StyleProp, type ViewStyle } from 'react-native'
import { Search, X } from 'lucide-react-native'
import { useT } from '@/i18n'
import { makeStyles, useTheme } from '@/theme'
import { IconButton } from './IconButton'
import { useBox } from './box'
import { height, icon, MAX_TEXT, useListInset } from './metrics'

export interface SearchFieldProps {
  value: string
  onChangeText: (text: string) => void
  /** Read out as the field's name, and shown while it is empty. */
  label: string
  autoFocus?: boolean
  /** What is searched is code: a branch, a path. */
  mono?: boolean
  style?: StyleProp<ViewStyle>
}

/** The field with a magnifier, a button that empties it, and the keyboard's Search key. Filtering happens as you type. */
export function SearchField({ value, onChangeText, label, autoFocus, mono, style }: SearchFieldProps) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const listInset = useListInset()
  const [focused, setFocused] = useState(false)
  const box = useBox({ focused })
  return (
    <View style={[box, listInset, style]}>
      <Search size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus={autoFocus}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={t.colors.fgSubtle}
        selectionColor={t.colors.accent}
        cursorColor={t.colors.accent}
        keyboardAppearance={t.dark ? 'dark' : 'light'}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="never"
        maxFontSizeMultiplier={MAX_TEXT}
        style={[s.input, mono && s.mono, Platform.OS === 'web' && s.web]}
      />
      {value ? <IconButton icon={X} label={tr('m.kit.clearSearch')} size="sm" edge="end" haptic="select" onPress={() => onChangeText('')} /> : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  input: { flex: 1, minWidth: 0, minHeight: height.row - 2, paddingVertical: 9, paddingHorizontal: 0, color: t.colors.fg, ...t.fonts.regular, fontSize: t.type.bodySm.fontSize },
  mono: { ...t.fonts.mono, fontSize: t.type.code.fontSize },
  web: { outlineStyle: 'none' } as object,
}))
