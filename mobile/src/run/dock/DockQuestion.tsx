import type { ReactNode } from 'react'
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { COMPOSER_PAD } from '@/chat/ComposerRow'
import { makeStyles, space } from '@/theme'
import { haptic, height, line, Text } from '@/ui'

/** How much of the window a question may take: the rest is the run's, and above the keyboard there is less of it. */
const SHARE = { rest: 0.36, typing: 0.18 }

/**
 * A question, whole, over the field that answers it: it scrolls inside a limit, with its options as buttons under it. An
 * option is sent as it is pressed, like on the desktop.
 */
export function DockQuestion({ text, options, label, disabled, typing, onPick, children }: {
  text: string
  options: readonly string[]
  /** What the options are for, read out. */
  label: string
  disabled: boolean
  /** The keyboard is up. */
  typing: boolean
  onPick: (option: string) => void
  /** More about it, quieter. */
  children?: ReactNode
}) {
  const s = useStyles()
  const window = useWindowDimensions()
  return (
    <ScrollView
      style={[s.box, { maxHeight: Math.max(2 * height.row, window.height * (typing ? SHARE.typing : SHARE.rest)) }]}
      contentContainerStyle={s.in}
      keyboardShouldPersistTaps="handled"
    >
      {text ? <Text variant="bodySm" selectable>{text}</Text> : null}
      {children}
      {options.length
        ? (
            <View role="group" aria-label={label} style={s.options}>
              {options.map((option, i) => (
                <Pressable
                  key={`${i}:${option}`}
                  disabled={disabled}
                  onPress={() => { haptic('light'); onPick(option) }}
                  accessibilityRole="button"
                  accessibilityLabel={option}
                  accessibilityState={{ disabled }}
                  style={({ pressed }) => [s.option, pressed && s.pressed, disabled && s.off]}
                >
                  <Text variant="bodySm">{option}</Text>
                </Pressable>
              ))}
            </View>
          )
        : null}
    </ScrollView>
  )
}

const useStyles = makeStyles(t => ({
  box: { flexGrow: 0, borderBottomWidth: line.box, borderBottomColor: t.colors.lineSoft },
  in: { gap: space[2], paddingHorizontal: COMPOSER_PAD, paddingVertical: space[2] },
  options: { gap: space[2] },
  option: {
    minHeight: height.row,
    justifyContent: 'center',
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgRaised,
  },
  pressed: { borderColor: t.colors.lineStrong },
  off: { opacity: 0.45 },
}))
