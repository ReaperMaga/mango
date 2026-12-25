import { View } from 'react-native'
import { useT } from '@/i18n'
import { Banner, Button, edge, Status } from '@/ui'

/** The tunnel is being opened. */
export function PreviewConnecting() {
  const tr = useT()
  return <View style={{ padding: edge.start }}><Status label={tr('m.tools.connecting')} tone="busy" /></View>
}

/** The tunnel ended, or never opened: why, and another try. */
export function PreviewEnded({ message, onRetry }: { message: string; onRetry: () => void }) {
  const tr = useT()
  return (
    <View style={{ padding: edge.start }}>
      <Banner tone="error" title={tr('m.tools.previewEnded')} message={message} action={<Button label={tr('common.actions.retry')} size="sm" onPress={onRetry} />} />
    </View>
  )
}
