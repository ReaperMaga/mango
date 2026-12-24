import { View, type StyleProp, type ViewStyle } from 'react-native'
import { makeStyles } from '@/theme'

export interface LevelProps {
  /** What it measures, read out: "Session limit". */
  label: string
  /** How much is used, 0 to 100. */
  percent: number
  /** Gray until it runs short: `short` warms it, `out` is used up. */
  tone?: 'ok' | 'short' | 'out'
  style?: StyleProp<ViewStyle>
}

/** A limit's bar (the desktop's usage list): thin, gray, in its status colour only once it runs short. An untouched one is empty. */
export function Level({ label, percent, tone = 'ok', style }: LevelProps) {
  const s = useStyles()
  const shown = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0
  return (
    <View
      style={[s.track, style]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(shown) }}
    >
      {shown > 0 ? <View style={[s.fill, tone === 'short' && s.short, tone === 'out' && s.out, { width: `${shown}%` }]} /> : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  track: { alignSelf: 'stretch', height: 4, overflow: 'hidden', borderRadius: t.radius.xs, backgroundColor: t.colors.bgActive },
  fill: { minWidth: 4, height: '100%', borderRadius: t.radius.xs, backgroundColor: t.colors.fgMuted },
  short: { backgroundColor: t.colors.ripeRunning },
  out: { backgroundColor: t.colors.ripeError },
}))
