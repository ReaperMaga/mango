import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { Ellipsis, SquarePen, Wrench } from 'lucide-react-native'
import { useT } from '@/i18n'
import { useTheme } from '@/theme'
import { Banner, Button, EmptyState, icon, IconButton, ListRow, ListSection } from '@/ui'
import { syncEnv } from '@/remote/chatSync'
import { useEnvs } from '@/state/envs'
import { BarTitle, Fact, NextStrip, useNextStep } from '@/screens/EnvActions'
import { outOfReach } from '@/screens/envNext'
import { hasMenu, InstanceMenu, usePower, useToolNames } from '@/screens/InstanceTools'
import { INSTANCE_STATE } from '@/screens/names'
import { NewChatSheet } from '@/screens/NewChat'
import { ProjectList } from '@/screens/ProjectList'
import { ScreenScroll } from '@/screens/Screen'

/**
 * One instance of a server, after the desktop's `EnvInstancePage`: what is next, its projects (their chats are pulled in as
 * it opens), the tools that can be installed in it, and what is known about it.
 */
export default function InstanceScreen() {
  const tr = useT()
  const t = useTheme()
  const router = useRouter()
  const { id, instance } = useLocalSearchParams<{ id: string; instance: string }>()
  const env = useEnvs(st => st.envs.find(e => e.id === id) ?? null)
  const inst = useEnvs(st => st.instances[id]?.find(i => i.name === instance))
  const [refreshing, setRefreshing] = useState(false)
  const [newChat, setNewChat] = useState(false)
  const [menu, setMenu] = useState<'menu' | 'tools' | null>(null)
  const toolNames = useToolNames()

  /** All of its server again: its state may have changed too. */
  const reload = useCallback(async () => {
    const envs = useEnvs.getState()
    if (!envs.byId(id)) return
    await envs.refresh(id)
    if (useEnvs.getState().instances[id]?.find(i => i.name === instance)?.state === 'running') await syncEnv({ hostId: id, instance }).catch(() => {})
  }, [id, instance])

  useFocusEffect(useCallback(() => {
    const envs = useEnvs.getState()
    const known = envs.instances[id]?.find(i => i.name === instance)
    // Coming from its server's page the instances were just read: only what is in it is left to read.
    if (!known || envs.status[id]?.state === 'error') { void reload(); return }
    if (known.state !== 'running') return
    void envs.refreshProjects(id, instance).catch(() => {})
    void syncEnv({ hostId: id, instance }).catch(() => {})
  }, [id, instance, reload]))

  const power = usePower(env, reload)
  const { step, retrying, again, refresh: lookAgain } = useNextStep(env, instance, reload)

  if (!env) {
    return (
      <ScreenScroll>
        <Stack.Screen options={{ title: instance }} />
        <EmptyState title={tr('m.envs.removed')} body={tr('m.envs.removedHint')} action={<Button label={tr('m.envs.home')} onPress={() => router.dismissTo('/')} />} />
      </ScreenScroll>
    )
  }

  const refresh = async () => {
    setRefreshing(true)
    try { await lookAgain() } finally { setRefreshing(false) }
  }
  const away = outOfReach(step)
  const running = inst?.state === 'running'
  const kind = inst?.kind === 'virtual-machine' ? tr('envs.common.vm') : inst?.kind === 'container' ? tr('envs.common.container') : null

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
      <Stack.Screen
        options={{
          title: instance,
          headerTitle: () => <BarTitle text={instance} />,
          headerBackTitle: env.name,
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {running && !away ? <IconButton icon={SquarePen} label={tr('shell.chat.new')} onPress={() => setNewChat(true)} /> : null}
              {hasMenu(env, inst) ? <IconButton icon={Ellipsis} label={tr('m.envs.menuOf', { name: instance })} onPress={() => setMenu('menu')} /> : null}
            </View>
          ),
        }}
      />

      {step ? <NextStrip env={env} instance={instance} step={step} retrying={retrying} starting={!!power.busy} onRetry={() => void again()} onStart={name => power.run(name, 'start')} /> : null}
      {power.problem ? <Banner tone="error" message={power.problem} onDismiss={power.dismiss} /> : null}

      <ProjectList envId={id} instance={instance} quiet={away} onRetry={refresh} />

      {running && !away && hasMenu(env, inst)
        ? (
            <ListSection title={tr('envs.kit.tools')}>
              <ListRow
                title={tr('m.envs.tools')}
                titleLines={2}
                leading={<Wrench size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
                accessibilityHint={toolNames}
                onPress={() => setMenu('tools')}
              />
            </ListSection>
          )
        : null}

      <ListSection title={tr('envs.kit.details')}>
        <Fact label={tr('envs.server.title')} value={env.name} />
        {kind ? <Fact label={tr('envs.create.type')} value={kind} /> : null}
        {inst ? <Fact label={tr('envs.lore.state')} value={INSTANCE_STATE[inst.state].label} /> : null}
      </ListSection>

      {menu && inst ? <InstanceMenu env={env} inst={inst} power={power} tools={menu === 'tools'} onClose={() => setMenu(null)} /> : null}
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
