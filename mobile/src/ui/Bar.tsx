import type { ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { makeStyles } from '@/theme'
import { edge, height, line } from './metrics'

/**
 * A strip of controls across a surface (the desktop's `m-bar`): 44pt, one hairline under it, or over it at the foot of
 * a screen. Tabs or a name in the middle, `end` holds its icon buttons.
 */
export function Bar({ children, end, foot = false, style }: { children?: ReactNode; end?: ReactNode; foot?: boolean; style?: StyleProp<ViewStyle> }) {
  const s = useStyles()
  return (
    <View style={[s.bar, foot ? s.foot : s.head, style]}>
      <View style={s.main}>{children}</View>
      {end ? <View style={s.end}>{end}</View> : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: height.row + 4, borderColor: t.colors.lineSoft },
  head: { borderBottomWidth: line.hair },
  foot: { borderTopWidth: line.hair },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  // An icon button is measured by its icon: a 44pt target 3pt from the side puts an 18pt icon's end at 16.
  end: { flexDirection: 'row', alignItems: 'center', paddingRight: edge.start - (height.row - 18) / 2 },
}))
