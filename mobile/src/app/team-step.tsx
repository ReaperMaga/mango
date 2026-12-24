import { Stack, useLocalSearchParams } from 'expo-router'
import { useT } from '@/i18n'
import { useRunData } from '@/run/data'
import { RunMissing } from '@/run/RunMissing'
import { StepPage } from '@/run/StepPage'
import { useTeam } from '@/run/useTeam'

/** One step of a run, or one phase (`step=phase:<id>`). */
export default function TeamStep() {
  const { path = '', id = '', step = '' } = useLocalSearchParams<{ path: string; id: string; step: string }>()
  const t = useT()
  const team = useTeam(path, id)
  const data = useRunData(team)
  return (
    <>
      <Stack.Screen options={{ title: t(step.startsWith('phase:') ? 'runUI.phase' : 'm.runStep.title') }} />
      {data ? <StepPage key={step} data={data} team={team} step={step} /> : <RunMissing state={team} />}
    </>
  )
}
