import { Stack, useLocalSearchParams } from 'expo-router'
import { useT } from '@/i18n'
import { useRunData } from '@/run/data'
import { MemberEditPage, SettingsPage } from '@/run/menu/SettingsPage'
import { RunMissing } from '@/run/RunMissing'
import { TeamPage } from '@/run/TeamPage'
import { useTeam } from '@/run/useTeam'

/** Who works on a run. While it rests also how it goes on: its settings (`show=settings`) and one member's (`member`). */
export default function TeamPeople() {
  const { path = '', id = '', show, member } = useLocalSearchParams<{ path: string; id: string; show?: string; member?: string }>()
  const t = useT()
  const team = useTeam(path, id)
  const data = useRunData(team)
  const settings = show === 'settings'
  return (
    <>
      <Stack.Screen options={{ title: t(settings ? 'teamUI.set.title' : 'orchestrator.overview.team') }} />
      {!data
        ? <RunMissing state={team} />
        : member
          ? <MemberEditPage data={data} team={team} member={member} />
          : settings ? <SettingsPage data={data} team={team} /> : <TeamPage data={data} team={team} />}
    </>
  )
}
