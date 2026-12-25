import { useState, type ReactNode, type Ref } from 'react'
import { RefreshControl, ScrollView, type ScrollViewInstance, type ScrollViewProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { makeStyles, space, useTheme } from '@/theme'
import { edge, ListGround } from '@/ui'
import { Gutter } from '@/ui/metrics'

const GUTTER = { side: edge.start, top: space[2] }

/**
 * The scrolling body of a run's page and of the pages behind it. As `ScreenScroll`, but it lies over the dock, which
 * keeps clear of the keyboard and the home indicator by itself; a page without a dock passes `foot`.
 */
export function RunBody({ ref, children, onRefresh, foot = false, ...rest }: Pick<ScrollViewProps, 'onScroll' | 'onLayout' | 'onContentSizeChange'> & {
  ref?: Ref<ScrollViewInstance>
  children: ReactNode
  onRefresh?: () => Promise<void>
  /** Nothing stands under it: room for the home indicator. */
  foot?: boolean
}) {
  const t = useTheme()
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const [refreshing, setRefreshing] = useState(false)
  const refresh = async () => {
    setRefreshing(true)
    try { await onRefresh?.() } finally { setRefreshing(false) }
  }
  return (
    <ScrollView
      {...rest}
      ref={ref}
      style={s.body}
      contentContainerStyle={[s.content, { paddingBottom: (foot ? insets.bottom : 0) + space[6] }]}
      scrollEventThrottle={32}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      refreshControl={onRefresh
        ? <RefreshControl refreshing={refreshing} onRefresh={() => { void refresh() }} tintColor={t.colors.fgSubtle} colors={[t.colors.accent]} />
        : undefined}
    >
      <ListGround.Provider value="canvas">
        <Gutter.Provider value={GUTTER}>{children}</Gutter.Provider>
      </ListGround.Provider>
    </ScrollView>
  )
}

const useStyles = makeStyles(t => ({
  body: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  content: { paddingHorizontal: GUTTER.side, paddingTop: GUTTER.top, gap: space[4] },
}))
