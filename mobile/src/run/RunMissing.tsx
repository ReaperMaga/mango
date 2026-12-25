import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, edge, EmptyState, Status } from '@/ui'
import { problemText } from './problem'
import type { TeamState } from './useTeam'

/** In place of a run that is not there: still on its way, out of reach, or gone. */
export function RunMissing({ state }: { state: TeamState }) {
  const t = useT()
  const s = useStyles()
  const router = useRouter()
  if (state.offline) return <View style={s.page}><EmptyState title={t('m.errors.offline')} body={t('m.run.notLoaded')} /></View>
  if (state.loaded) return <View style={s.page}><EmptyState title={t('m.run.gone')} action={<Button label={t('m.runViews.showAll')} onPress={() => router.replace({ pathname: '/team', params: { path: state.path } })} />} /></View>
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
  return <View style={[s.page, s.wait]}><Status label={t('m.run.waitingForRun')} tone="busy" /></View>
}

const useStyles = makeStyles(t => ({
  page: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  wait: { paddingHorizontal: edge.start, paddingTop: space[2] },
}))
