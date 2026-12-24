import { Redirect, useLocalSearchParams } from 'expo-router'
import { parseEnvPath } from '~/utils/envPath'
import { MemberPage } from '@/runSetup/MemberPage'

/** One member of the team being set up for the project `?path=`: the lead or a reviewer by `id`, a worker by its place (`worker`, from 0). */
export default function TeamMemberScreen() {
  const { path, id, worker } = useLocalSearchParams<{ path?: string; id?: string; worker?: string }>()
  if (!path || !parseEnvPath(path) || !id && !/^\d$/.test(worker ?? '')) return <Redirect href="/" />
  return <MemberPage path={path} id={id} worker={id ? undefined : Number(worker)} />
}
