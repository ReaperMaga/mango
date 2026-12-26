import type { ComponentType, ReactNode } from 'react'
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native'
import type { LucideProps } from 'lucide-react-native'
import { makeStyles, space, useTheme, withAlpha, type Colors } from '@/theme'
import { Text } from './Text'
import { Spinner } from './Spinner'
import { haptic, type HapticKind } from './haptics'
import { height, icon as icons, line, MAX_CONTROL_TEXT } from './metrics'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps {
  label: string
  onPress?: () => void
  /**
   * The desktop's `UiButton`. Primary: the one thing to do next, one per surface. Secondary: everything else. Ghost: a
   * way back, or a button in a bar. Danger: it cannot be taken back; it asks first, and `danger-solid` is the button
   * that then does it.
   */
  variant?: ButtonVariant
  /** 44pt; `sm` is drawn 36pt high in rows, bars and strips, and its hit area still reaches 44. `lg` is 44 too. */
  size?: ButtonSize
  icon?: ComponentType<LucideProps>
  loading?: boolean
  disabled?: boolean
  /** Full width. */
  block?: boolean
  /** A ghost button at the end (or start) of its line: its text, not its fill, meets the edge. */
  edge?: 'start' | 'end'
  haptic?: HapticKind
  /** Read out instead of the label, where several buttons on a screen have the same one. */
  accessibilityLabel?: string
  accessibilityHint?: string
  style?: StyleProp<ViewStyle>
}

/** Ink per variant: the label, the icon and the spinner share it. */
const ink: Record<Exclude<ButtonVariant, 'danger-solid'>, keyof Colors> = {
  primary: 'accentFg',
  secondary: 'fg',
  ghost: 'fgMuted',
  danger: 'ripeErrorFg',
}
/** On the filled danger button: dark ink on the dark theme's light red, white on the light theme's deeper one. */
const onDanger = { dark: 'bgInset', light: 'bgCanvas' } as const

export function Button({ label, onPress, variant = 'secondary', size = 'md', icon: Icon, loading = false, disabled = false, block = false, edge, haptic: kind, accessibilityLabel, accessibilityHint, style }: ButtonProps) {
  const t = useTheme()
  const s = useStyles()
  const off = disabled || loading
  const faded = disabled && !loading
  // A primary button that can't be pressed gives up the accent: a faded one would still look like the next step.
  const color = variant === 'primary' && faded ? t.colors.fgSubtle : t.colors[variant === 'danger-solid' ? onDanger[t.scheme] : ink[variant]]
  const h = size === 'sm' ? height.small : height.row
  const pad = size === 'sm' ? PAD_SMALL : PAD
  return (
    <Pressable
      onPress={() => {
        if (kind) haptic(kind)
        onPress?.()
      }}
      disabled={off}
      hitSlop={(height.row - h) / 2}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: off, busy: loading }}
      style={({ pressed }) => [
        s.base,
        s[variant],
        pressed && !off && s[`${variant}Pressed`],
        { minHeight: h, paddingHorizontal: pad },
        edge === 'end' && { marginRight: -pad - line.box },
        edge === 'start' && { marginLeft: -pad - line.box },
        block && s.block,
        faded && (variant === 'primary' ? s.primaryOff : s.off),
        style,
      ]}
    >
      {loading ? <Spinner size={14} color={color} /> : Icon ? <Icon size={icons.size} strokeWidth={icons.stroke} color={color} /> : null}
      <Text variant={variant === 'primary' || variant === 'danger-solid' ? 'label' : 'bodySm'} numberOfLines={1} maxFontSizeMultiplier={MAX_CONTROL_TEXT} style={[s.label, { color }]}>{label}</Text>
    </Pressable>
  )
}

/** Buttons side by side, 8pt apart; they go below each other when they do not fit. */
export function ButtonRow({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }, style]}>{children}</View>
}

const PAD = 15
const PAD_SMALL = 11
const useStyles = makeStyles(t => ({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    gap: space[2],
    maxWidth: '100%',
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: 'transparent',
  },
  block: { alignSelf: 'stretch' },
  label: { flexShrink: 1 },
  primary: { backgroundColor: t.colors.accent, backgroundImage: t.paint.accent },
  primaryPressed: { backgroundColor: t.colors.accentStrong, backgroundImage: t.paint.accentHover },
  primaryOff: { backgroundColor: t.colors.bgActive, backgroundImage: 'none' },
  secondary: { backgroundColor: t.colors.bgRaised, borderColor: t.colors.line },
  secondaryPressed: { borderColor: t.colors.lineStrong },
  ghost: {},
  ghostPressed: { backgroundColor: t.colors.bgHover },
  danger: { borderColor: withAlpha(t.colors.ripeError, 0.45) },
  dangerPressed: { backgroundColor: t.colors.diffDelBg },
  'danger-solid': { backgroundColor: t.colors.ripeError },
  'danger-solidPressed': { backgroundColor: t.colors.ripeErrorStrong },
  off: { opacity: 0.45 },
}))
