import type { ComponentRef, ComponentType, Ref } from 'react'
import { Pressable, type StyleProp, type View, type ViewStyle } from 'react-native'
import type { LucideProps } from 'lucide-react-native'
import { makeStyles, useTheme } from '@/theme'
import { haptic, type HapticKind } from './haptics'
import { height, icon } from './metrics'

export interface IconButtonProps {
  icon: ComponentType<LucideProps>
  /** Read out and required: an icon alone never names its action. */
  label: string
  onPress?: () => void
  /** md: a 44pt square. sm: a 32pt square in a row or a field; its hit area still reaches 44. */
  size?: 'sm' | 'md'
  /** Toggled on: filled, in primary ink. */
  active?: boolean
  disabled?: boolean
  /** Icon colour at rest; subtle ink by default. */
  color?: string
  /** It ends (or starts) its line: the icon, not its target, meets the edge the text keeps. */
  edge?: 'start' | 'end'
  haptic?: HapticKind
  style?: StyleProp<ViewStyle>
  ref?: Ref<ComponentRef<typeof View>>
}

const SMALL = 32

/** An icon to press (the desktop's `UiIconButton`): no fill at rest. */
export function IconButton({ icon: Icon, label, onPress, size = 'md', active = false, disabled = false, color, edge, haptic: kind, style, ref }: IconButtonProps) {
  const t = useTheme()
  const s = useStyles()
  const box = size === 'md' ? height.row : SMALL
  const hang = -(box - icon.size) / 2
  return (
    <Pressable
      ref={ref}
      onPress={() => {
        if (kind) haptic(kind)
        onPress?.()
      }}
      disabled={disabled}
      hitSlop={(height.row - box) / 2}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: active || undefined }}
      style={({ pressed }) => [
        s.base,
        { width: box, height: box },
        edge === 'end' && { marginRight: hang },
        edge === 'start' && { marginLeft: hang },
        (pressed || active) && s.active,
        disabled && s.disabled,
        style,
      ]}
    >
      {({ pressed }) => (
        <Icon size={icon.size} strokeWidth={icon.stroke} color={pressed || active ? t.colors.fg : (color ?? t.colors.fgSubtle)} />
      )}
    </Pressable>
  )
}

const useStyles = makeStyles(t => ({
  base: { alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.sm, borderCurve: 'continuous' },
  active: { backgroundColor: t.colors.bgActive },
  disabled: { opacity: 0.45 },
}))
