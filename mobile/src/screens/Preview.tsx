import { View } from 'react-native'
import { useT } from '@/i18n'
import { edge, EmptyState } from '@/ui'

/** The web preview has no SSH, so there is no tunnel to show a server through. */
export function Preview(_: { path: string; port: number }) {
  const tr = useT()
  return <View style={{ padding: edge.start }}><EmptyState title={tr('m.tools.unavailable')} body={tr('m.tools.previewPhone')} /></View>
}
