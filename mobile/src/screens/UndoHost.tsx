import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import { usePathname } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { space } from '@/theme'
import { UndoBar } from '@/ui'
import { useUndo } from '@/state/undo'

/**
 * Where the undo bar shows: once, over every screen, at the bottom above the home indicator. Going
 * to another screen puts it away (an Undo that has left the list it belongs to would surprise).
 */
export function UndoHost() {
  const offer = useUndo(s => s.current)
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
  useEffect(() => { useUndo.getState().dismiss() }, [pathname])
  if (!offer) return null
  return (
    <View style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', paddingHorizontal: space[4], paddingBottom: insets.bottom + space[3] }]} pointerEvents="box-none">
      <UndoBar key={offer.key} message={offer.message} onUndo={() => useUndo.getState().run()} />
    </View>
  )
}
