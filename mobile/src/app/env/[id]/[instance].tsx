import { useCallback, useState } from 'react'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { SquarePen } from 'lucide-react-native'
import { Banner, Button, IconButton, ListRow, ListSection, Sheet } from '@/ui'
import { backend } from '@/remote'
import { components, type ComponentId } from '@/remote/components'
import { useStrings } from '@/state/strings'
import { messageOf } from '@/screens/names'
import { syncEnv } from '@/remote/chatSync'
import { useEnvs } from '@/state/envs'
import { NewChatSheet } from '@/screens/NewChat'
import { ProjectList } from '@/screens/ProjectList'
import { ScreenScroll } from '@/screens/Screen'

/** One running instance of a server: its projects, with their chats pulled in as it opens. */
export default function InstanceScreen() {
  const { id, instance } = useLocalSearchParams<{ id: string; instance: string }>()
  const env = useEnvs(st => st.envs.find(e => e.id === id))
  const envName = env?.name ?? ''
  const tr = useStrings()
  const [picked, choose] = useState<ComponentId>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<ComponentId>()
  const install = async (component: ComponentId) => {
    setBusy(true)
    setDone(undefined)
    setError('')
    try {
      await backend.installComponent(id, instance, component)
      setDone(component)
      choose(undefined)
    } catch (e) { setError(messageOf(e)) }
    finally { setBusy(false) }
  }
  const router = useRouter()
  const [refreshing, setRefreshing] = useState(false)
  const [newChat, setNewChat] = useState(false)

  const load = useCallback(async () => {
    if (!useEnvs.getState().byId(id)) return
    await Promise.all([
      useEnvs.getState().refreshProjects(id, instance).catch(() => {}),
      syncEnv({ hostId: id, instance }).catch(() => {}),
    ])
  }, [id, instance])

  useFocusEffect(useCallback(() => { void load() }, [load]))

  const refresh = async () => {
    setRefreshing(true)
    try { await load() } finally { setRefreshing(false) }
  }

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
      <Stack.Screen
        options={{
          title: instance,
          headerBackTitle: envName,
          headerRight: () => <IconButton icon={SquarePen} label="New chat" onPress={() => setNewChat(true)} />,
        }}
      />
      <ProjectList envId={id} instance={instance} onRetry={refresh} />
      {env?.server && !env.joined ? <>
        <ListSection title={tr('Install or update components')} footer={backend.real ? undefined : tr('Simulated')}>
          {(Object.keys(components) as ComponentId[]).map(key =>
            <ListRow key={key} title={components[key]} disabled={busy} detail={done === key ? tr('Installed') : undefined}
              onPress={() => { setError(''); choose(key) }} />)}
        </ListSection>
        {picked ? <Sheet visible title={components[picked] + ' · ' + instance} onClose={() => { if (!busy) choose(undefined) }}>
          <Banner message={tr('This installs or updates system software as root in this instance. Keep Mango open until it finishes.')} />
          {error ? <Banner tone="error" message={error} /> : null}
          <Button loading={busy} disabled={busy || !backend.real} label={tr('Confirm installation')} onPress={() => void install(picked)} />
        </Sheet> : null}
      </> : null}
      <NewChatSheet
        visible={newChat}
        envId={id}
        instance={instance}
        onClose={() => setNewChat(false)}
        onCreated={(chat) => { setNewChat(false); router.push({ pathname: '/chat/[id]', params: { id: chat } }) }}
      />
    </ScreenScroll>
  )
}
