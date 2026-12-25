import type { ReactNode } from 'react'
import { ScrollView, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { makeStyles, space } from '@/theme'
import { edge } from '@/ui'

/**
 * What an action said, at the foot of its screen: in sight wherever the page was scrolled to. A long one (a hook's
 * output) scrolls inside. `last`: nothing stands under it, so it keeps clear of the home indicator itself.
 */
export function ActionDock({ last = false, children }: { last?: boolean; children: ReactNode }) {
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  return (
    <View style={[s.dock, { maxHeight: height * 0.4, paddingBottom: last ? Math.max(insets.bottom, space[3]) : space[3] }]}>
      <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" alwaysBounceVertical={false}>{children}</ScrollView>
    </View>
  )
}

const useStyles = makeStyles(() => ({
  dock: { flexShrink: 1, paddingHorizontal: edge.start, paddingTop: space[2] },
  scroll: { flexGrow: 0 },
  content: { gap: space[2] },
}))
