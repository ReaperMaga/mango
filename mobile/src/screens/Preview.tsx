import { View } from 'react-native'
import { useT } from '@/i18n'
import { pageMockState } from '@/remote/mockStates'
import { edge, EmptyState } from '@/ui'
import { PreviewConnecting, PreviewEnded } from './PreviewNotes'

/** The web preview has no SSH, so there is no tunnel to show a server through; `?mock=slow` and `fail` show how one starts and ends. */
export function Preview(_: { path: string; port: number }) {
  const tr = useT()
  if (pageMockState === 'slow') return <PreviewConnecting />
  if (pageMockState === 'fail') return <PreviewEnded message={tr('m.errors.devServer')} onRetry={() => {}} />
  return <View style={{ padding: edge.start }}><EmptyState title={tr('m.tools.unavailable')} body={tr('m.tools.previewPhone')} /></View>
}
