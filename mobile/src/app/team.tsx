import { useLocalSearchParams } from 'expo-router'
import { RunList } from '@/run/RunList'
import { RunPage } from '@/run/RunPage'
import { useTeam } from '@/run/useTeam'
import { SlicePage } from '@/slices/SlicePage'
import { useSliceRuns } from '@/state/sliceRuns'

/** The Orchestrator in a project: one run (`id`), or the list of them. */
export default function Team() {
  const { path = '', id } = useLocalSearchParams<{ path: string; id?: string }>()
  return <Project key={path} path={path} id={id || undefined} />
}

function Project({ path, id }: { path: string; id?: string }) {
  const team = useTeam(path, id)
  const slices = useSliceRuns(s => (id ? s.runs[id] : undefined))
  if (slices?.run.projectPath === path) return <SlicePage key={id} state={team} team={slices} />
  return id ? <RunPage team={team} /> : <RunList team={team} />
}
