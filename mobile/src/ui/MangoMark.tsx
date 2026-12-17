import Svg, { Path } from 'react-native-svg'
import { useTheme } from '@/theme'

/**
 * Ripe, shared with the desktop's `ui/MangoMark.vue` and `assets/icon.svg`:
 * one solid mango silhouette in the accent and a detached leaf in unripe green.
 */
export function MangoMark({ size = 18 }: { size?: number }) {
  const t = useTheme()
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityRole="image" accessibilityLabel="Mango">
      <Path fill={t.colors.accent} d="M61 30C80 23 99 37 97 59C95 84 77 104 52 106C31 108 15 98 15 83C15 69 29 63 34 49C39 37 48 32 61 30Z" />
      <Path fill={t.colors.ripeQueued} d="M63 24C64 11 77 5 94 9C90 22 78 28 63 24Z" />
    </Svg>
  )
}
