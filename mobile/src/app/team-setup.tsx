import { Redirect, useLocalSearchParams } from 'expo-router'
import { parseEnvPath } from '~/utils/envPath'
import { SliceSetup } from '@/slices/setup/SliceSetup'

/** Setting up an Orchestrator run: `?path=` is the project. */
export default function TeamSetupScreen() {
  const { path } = useLocalSearchParams<{ path?: string }>()
  if (!path || !parseEnvPath(path)) return <Redirect href="/" />
  return <SliceSetup key={path} path={path} />
}
