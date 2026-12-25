import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import type { AgentId } from '~/types/chat'
import { parseEnvPath } from '~/utils/envPath'
import { useT } from '@/i18n'
import { backend } from '@/remote'
import { PersonaForm } from '@/runSetup/PersonaForm'
import { RunSettingsRows } from '@/runSetup/RunSettingsRows'
import { useModelNames, useTeamWords } from '@/runSetup/useTeamWords'
import { ScreenScroll } from '@/screens/Screen'
import { useEnvs } from '@/state/envs'
import { space } from '@/theme'
import { AgentIcon, Button, EmptyState, icon, ListRow, ListSection, Text } from '@/ui'
import type { RunPartProps } from '../nav'
import { mayEdit } from './entries'
import { useMenuNav } from './useMenuNav'
import { useRunEdits } from './useRunEdits'

/** The agents' CLIs in the project's environment; null until they are known. */
function useInstalled(path: string) {
  const at = parseEnvPath(path)
  const env = useEnvs(st => st.envs.find(e => e.id === at?.hostId))
  const instance = at?.instance
  const [installed, setInstalled] = useState<AgentId[] | null>(null)
  useEffect(() => {
    let live = true
    // Only a note beside a choice: when it cannot be read, there is none.
    if (env && instance) backend.agentsInstalled(env, instance).then((list) => { if (live) setInstalled(list) }, () => {})
    return () => { live = false }
  }, [env, instance])
  return installed
}

/** The way on from a page with nothing to change. */
function BackButton() {
  const t = useT()
  const router = useRouter()
  return router.canGoBack() ? <Button label={t('common.actions.back')} onPress={() => router.back()} /> : null
}

/** In place of the choices while the run takes none. */
function NotNow({ data }: Pick<RunPartProps, 'data'>) {
  const t = useT()
  return <EmptyState title={t(data.mine && data.run.status === 'running' ? 'teamUI.menu.settingsHint' : 'm.runMenu.settingsOver')} action={<BackButton />} />
}

/** How a resting run goes on (the desktop's dialog around `OrchestratorSettings.vue`): its settings, and what each member runs on. */
export function SettingsPage({ data, team }: RunPartProps) {
  const { path } = data
  const t = useT()
  const words = useTeamWords(path)
  const nav = useMenuNav(path, data.run.id)
  const installed = useInstalled(path)
  const { run, change, ui } = useRunEdits({ data, team })
  useModelNames(run.personas, path)
  // Workers of the current format are changed as groups, with the rows under them.
  const people = run.personas.filter(p => p.role !== 'worker' || !run.format)
  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: t('teamUI.set.title') }} />
      {ui}
      {mayEdit(data)
        ? (
            <>
              <Text variant="caption" tone="subtle">{t('teamUI.set.next')}</Text>
              <ListSection title={t('orchestrator.overview.team')}>
                {people.map(p => (
                  <ListRow
                    key={p.id}
                    title={words.personaName(p)}
                    titleLines={2}
                    subtitle={[words.runsOn(p), words.strictnessText(p)].filter(Boolean).join(' · ')}
                    subtitleLines={2}
                    leading={<AgentIcon agent={p.agent} size={icon.size} />}
                    onPress={() => nav.member(p.id)}
                  />
                ))}
              </ListSection>
              <RunSettingsRows run={run} onChange={change} installed={installed} />
            </>
          )
        : <NotNow data={data} />}
    </ScreenScroll>
  )
}

/** One member of a resting run: what it runs on, and for a reviewer how strict it is (the desktop's `OrchestratorPersonaEditor.vue`). */
export function MemberEditPage({ data, team, member }: RunPartProps & { member: string }) {
  const { path } = data
  const t = useT()
  const words = useTeamWords(path)
  const installed = useInstalled(path)
  const { run, change, ui } = useRunEdits({ data, team })
  const persona = run.personas.find(p => p.id === member)
  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: persona ? words.personaName(persona) : t('orchestrator.overview.team') }} />
      {ui}
      {!persona
        ? <EmptyState title={t('m.setup.memberGone')} action={<BackButton />} />
        : mayEdit(data)
          ? (
              <View style={{ gap: space[4] }}>
                <Text variant="caption" tone="subtle">{t('teamUI.set.next')}</Text>
                <PersonaForm run={run} persona={persona} path={path} installed={installed} onChange={change} />
              </View>
            )
          : <NotNow data={data} />}
    </ScreenScroll>
  )
}
