import { View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import { reviewersOf, workersOf } from '~/utils/orchestration'
import { moveReviewer, removeRunPersona, withoutWorker } from '~/utils/runDraft'
import { setWorkerGroups } from '~/utils/runWorkflow'
import { useT } from '@/i18n'
import { ScreenScroll } from '@/screens/Screen'
import { space } from '@/theme'
import { Button, EmptyState, ListRow, ListSection } from '@/ui'
import { newGroupId, PersonaForm } from './PersonaForm'
import { useTeamWords } from './useTeamWords'
import { useSetupFacts } from './useSetupFacts'
import { useRunDrafts } from './draft'

/** One member of the team being set up: a worker by its place, the lead or a reviewer by its id. Every change is kept as it is made. */
export function MemberPage({ path, id, worker }: { path: string; id?: string; worker?: number }) {
  const tr = useT()
  const { personaName } = useTeamWords(path)
  const router = useRouter()
  const { draft, installed } = useSetupFacts(path)
  const run = draft?.run
  const persona = run && (worker === undefined ? run.personas.find(p => p.id === id && p.role !== 'worker') : workersOf(run)[worker])
  if (!run || !persona) {
    return (
      <ScreenScroll>
        <Stack.Screen options={{ title: tr('orchestrator.overview.team') }} />
        {run ? <EmptyState title={tr('m.setup.memberGone')} action={<Button label={tr('common.actions.back')} onPress={() => { if (router.canGoBack()) router.back(); else router.replace({ pathname: '/team-setup', params: { path } }) }} />} /> : null}
      </ScreenScroll>
    )
  }
  const { edit } = useRunDrafts.getState()
  const reviewers = reviewersOf(run)
  const place = reviewers.findIndex(p => p.id === persona.id)
  const remove = () => {
    router.back()
    edit(path, copy => (worker === undefined ? removeRunPersona(copy, persona.id) : setWorkerGroups(copy, withoutWorker(copy, worker, newGroupId))))
  }
  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: worker === undefined ? personaName(persona) : tr('teamUI.set.worker', { n: worker + 1 }) }} />
      <View style={{ paddingBottom: space[4] }}>
        <PersonaForm run={run} persona={persona} path={path} installed={installed} onChange={change => edit(path, change)} />
      </View>
      {persona.role === 'lead'
        ? null
        : (
            <ListSection>
              {place > 0 ? <ListRow title={tr('orchestrator.setup.moveUp')} accessory="none" onPress={() => edit(path, copy => moveReviewer(copy, persona.id, -1))} /> : null}
              {place >= 0 && place < reviewers.length - 1 ? <ListRow title={tr('orchestrator.setup.moveDown')} accessory="none" onPress={() => edit(path, copy => moveReviewer(copy, persona.id, 1))} /> : null}
              <ListRow title={tr('teamUI.set.remove')} destructive accessory="none" onPress={remove} />
            </ListSection>
          )}
    </ScreenScroll>
  )
}
