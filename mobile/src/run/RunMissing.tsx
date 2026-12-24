import { View } from 'react-native'
import { useT } from '@/i18n'
import { makeStyles } from '@/theme'
import { Button, EmptyState, Spinner } from '@/ui'
import { problemText } from './problem'
import type { TeamState } from './useTeam'

/** In place of a run that is not there: still on its way, out of reach, or gone. */
export function RunMissing({ state }: { state: TeamState }) {
  const t = useT()
  const s = useStyles()
  if (state.offline) return <View style={s.page}><EmptyState title={t('m.errors.offline')} body={t('m.run.notLoaded')} /></View>
  if (state.loaded) return <View style={s.page}><EmptyState title={t('m.run.gone')} /></View>
  if (state.failing) {
    return (
      <View style={s.page}>
        <EmptyState
          title={t('m.run.notLoaded')}
          body={problemText(state.error, t)}
          action={<Button label={t('common.actions.retry')} onPress={() => { void state.reload() }} />}
        />
      </View>
    )
  }
  return <View style={[s.page, s.center]}><Spinner label={t('m.run.waitingForRun')} /></View>
}

const useStyles = makeStyles(t => ({
  page: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  center: { alignItems: 'center', justifyContent: 'center' },
}))
