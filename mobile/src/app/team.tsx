import { useLocalSearchParams } from 'expo-router'
import { RunList } from '@/run/RunList'
import { RunPage } from '@/run/RunPage'
import { useTeam } from '@/run/useTeam'

/** The Orchestrator in a project: one run (`id`), or the list of them. */
export default function Team() {
  const { path = '', id } = useLocalSearchParams<{ path: string; id?: string }>()
  return <Project key={path} path={path} id={id || undefined} />
}

function Project({ path, id }: { path: string; id?: string }) {
  const team = useTeam(path, id)
  return id ? <RunPage team={team} /> : <RunList team={team} />
}
