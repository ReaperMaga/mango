import { Redirect, Stack } from 'expo-router'
import { MissionControl } from '@/plugins/mission-control/MissionControl'
import { usePrefs } from '@/state/prefs'

export default function MissionControlScreen() {
  const loaded = usePrefs(st => st.loaded)
  const enabled = usePrefs(st => st.plugins.includes('mission-control'))
  if (!loaded) return null
  if (!enabled) return <Redirect href="/settings/plugins" />
  return (
    <>
      <Stack.Screen options={{ title: 'Mission Control' }} />
      <MissionControl />
    </>
  )
}
