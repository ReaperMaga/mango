import { View } from 'react-native'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Level, Text } from '@/ui'
import { percentText, usageLevel, type UsageLevel } from './usageText'

/** How a limit's level is drawn: its bar, and the ink of its number. Quiet until it runs short. */
export const LEVEL_LOOK = {
  ok: { bar: 'ok', ink: 'fg' },
  high: { bar: 'short', ink: 'running' },
  full: { bar: 'out', ink: 'error' },
} as const satisfies Record<UsageLevel, unknown>

/** A limit at the end of its row: a short bar and the number. `label` is read out for it. */
export function UsageGauge({ percent, label }: { percent: number; label?: string }) {
  const tr = useT()
  const s = useStyles()
  const look = LEVEL_LOOK[usageLevel(percent)]
  return (
    <View style={s.wrap}>
      <Level label={label ?? tr('m.usage.used')} percent={percent} tone={look.bar} style={s.bar} />
      <Text variant="bodySm" tone={look.ink} tabular numberOfLines={1} style={s.number} aria-hidden>{percentText(percent)}</Text>
    </View>
  )
}

const useStyles = makeStyles(() => ({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  bar: { alignSelf: 'center', width: 64 },
  number: { minWidth: 40, textAlign: 'right' },
}))
