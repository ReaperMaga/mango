import { useCallback, useMemo, useState } from 'react'
import { View } from 'react-native'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { Box, Ellipsis, Monitor, SquarePen } from 'lucide-react-native'
import type { Thread } from '~/types/chat'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, EmptyState, icon, IconButton, ListRow, ListSection, Spinner, Status } from '@/ui'
import { envOf, syncEnv } from '@/remote/chatSync'
import { hostOf } from '@/remote/mangoServer'
import type { Env, Instance } from '@/remote/types'
import { useEnvs } from '@/state/envs'
import { useThreads } from '@/state/threads'
import { BarTitle, EnvActions, Fact, NextStrip, StateEnd, useNextStep } from '@/screens/EnvActions'
import { outOfReach } from '@/screens/envNext'
import { hasMenu, InstanceMenu, ToolRows, usePower, type Power } from '@/screens/InstanceTools'
import { INSTANCE_STATE, expiryText } from '@/screens/names'
import { NewChatSheet } from '@/screens/NewChat'
import { activityOf, ProjectList } from '@/screens/ProjectList'
import { ScreenScroll } from '@/screens/Screen'

const address = ({ endpoint: e }: Env) => `${e.host.includes(':') ? `[${e.host}]` : e.host}${e.port === 22 ? '' : `:${e.port}`}`

/**
 * One saved environment, after the desktop's `EnvServerPage` and `EnvInstancePage`: what is next, then the instances of an
 * own server, or the projects of a shared environment (it is a single instance), and what is known about it. Its "more"
 * button renames, checks and removes it.
 */
export default function EnvScreen() {
  const tr = useT()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const env = useEnvs(st => st.envs.find(e => e.id === id) ?? null)
  const loaded = useEnvs(st => st.loaded)
  const instances = useEnvs(st => st.instances[id])
  const [menu, setMenu] = useState(false)
  const [tools, setTools] = useState(false)
  const [newChat, setNewChat] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    const e = useEnvs.getState().byId(id)
    if (!e) return
    await useEnvs.getState().refresh(id)
    // Chats other computers wrote since: for a joined env its one instance, for a server every running one.
    const running = e.joined ? [e.joined.instance] : (useEnvs.getState().instances[id] ?? []).filter(i => i.state === 'running').map(i => i.name)
    await Promise.all(running.map(instance => syncEnv({ hostId: id, instance }).catch(() => {})))
  }, [id])

  // `loaded`: a link straight to this page is here before the saved list is.
  useFocusEffect(useCallback(() => { if (loaded) void load() }, [load, loaded]))

  const power = usePower(env, load)
  const { step, retrying, again, refresh: lookAgain } = useNextStep(env, env?.joined?.instance ?? null, load)

  if (!env) {
    return (
      <ScreenScroll>
        <Stack.Screen options={{ title: '' }} />
        {loaded ? <EmptyState title={tr('m.envs.removed')} body={tr('m.envs.removedHint')} action={<Button label={tr('m.envs.home')} onPress={() => router.dismissTo('/')} />} /> : null}
      </ScreenScroll>
    )
  }

  const refresh = async () => {
    setRefreshing(true)
    try { await lookAgain() } finally { setRefreshing(false) }
  }
  const away = outOfReach(step)
  const shared = env.joined
  /** A chat needs an environment to run in. */
  const nowhere = !shared && instances?.length === 0

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
      <Stack.Screen
        options={{
          title: env.name,
          headerTitle: () => <BarTitle text={env.name} />,
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {away || nowhere ? null : <IconButton icon={SquarePen} label={tr('shell.chat.new')} onPress={() => setNewChat(true)} />}
              <IconButton icon={Ellipsis} label={tr('envs.instance.moreActions')} onPress={() => setMenu(true)} />
            </View>
          ),
        }}
      />

      {step ? <NextStrip env={env} instance={shared?.instance ?? null} step={step} retrying={retrying} starting={!!power.busy} onRetry={() => void again()} onStart={name => power.run(name, 'start')} /> : null}
      {power.problem ? <Banner tone="error" message={power.problem} onDismiss={power.dismiss} /> : null}

      {shared
        ? <ProjectList envId={env.id} instance={shared.instance} quiet={away} onRetry={refresh} />
        : <Instances env={env} instances={instances} quiet={away} power={power} />}

      {shared && !away ? <ToolRows env={env} instance={shared.instance} onTools={() => setTools(true)} /> : null}
      {shared && tools ? <InstanceMenu env={env} inst={{ name: shared.instance, state: 'running', kind: null }} power={power} tools onClose={() => setTools(false)} /> : null}

      <ListSection title={tr('envs.kit.details')}>
        {shared?.sharedFrom ? <Fact label={tr('envs.join.sharedFrom')} value={shared.sharedFrom} /> : null}
        <Fact label={tr('envs.common.connectsTo')} value={shared ? address(env) : `${env.endpoint.user}@${address(env)}`} mono />
        {env.fromServer ? <Fact label={tr('m.server.from')} value={hostOf(env.fromServer.url)} /> : null}
        {shared && !env.fromServer ? <Fact label={tr('envs.common.accessEnds')} value={expiryText(shared.expiresAt)} /> : null}
        {env.server?.incusRemote ? <Fact label={tr('envs.host.remote')} value={env.server.incusRemote} mono /> : null}
      </ListSection>

      <NewChatSheet
        visible={newChat}
        envId={env.id}
        onClose={() => setNewChat(false)}
        onCreated={(chat) => { setNewChat(false); router.push({ pathname: '/chat/[id]', params: { id: chat } }) }}
      />
      <EnvActions envId={env.id} visible={menu} onClose={() => setMenu(false)} onRemoved={() => router.back()} />
    </ScreenScroll>
  )
}

/** The instances of an own server: one line each with how it stands, a second one while a chat in it works, waits or failed. */
function Instances({ env, instances, quiet, power }: { env: Env; instances: Instance[] | undefined; quiet: boolean; power: Power }) {
  const tr = useT()
  const t = useTheme()
  const s = useStyles()
  const router = useRouter()
  const threads = useThreads(st => st.threads)
  const elsewhere = useThreads(st => st.elsewhere)
  const [menuOf, setMenuOf] = useState<string | null>(null)
  const chats = useMemo(() => {
    const m = new Map<string, Thread[]>()
    for (const th of Object.values(threads)) {
      const at = envOf(th.projectPath)
      if (!at || at.hostId !== env.id || th.archived || th.parentId) continue
      const list = m.get(at.instance)
      if (list) list.push(th)
      else m.set(at.instance, [th])
    }
    return m
  }, [threads, env.id])

  if (!instances) return quiet ? null : <View style={s.loading}><Status label={tr('m.envs.loading')} tone="busy" /></View>
  if (!instances.length) return quiet ? null : <EmptyState title={tr('m.envs.none')} body={tr('m.envs.noneHint')} />

  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const picked = instances.find(i => i.name === menuOf)
  return (
    <>
      <ListSection title={tr('envs.common.title')}>
        {instances.map((inst) => {
          const word = INSTANCE_STATE[inst.state]
          const doing = activityOf(chats.get(inst.name) ?? [], elsewhere, tr)
          const Icon = inst.kind === 'virtual-machine' ? Monitor : Box
          return (
            <ListRow
              key={inst.name}
              title={inst.name}
              leading={<Icon {...gray} />}
              subtitle={doing?.text}
              subtitleTone={doing?.tone}
              accessory="none"
              trailing={(
                <>
                  {power.busy === inst.name ? <Spinner size={14} label={tr('common.actions.loading')} /> : <StateEnd label={word.label} tone={word.tone} />}
                  {hasMenu(env, inst)
                    ? <IconButton icon={Ellipsis} label={tr('m.envs.menuOf', { name: inst.name })} edge="end" disabled={!!power.busy} onPress={() => setMenuOf(inst.name)} />
                    : null}
                </>
              )}
              accessibilityLabel={[inst.name, word.label, doing?.text].filter(Boolean).join(', ')}
              onPress={() => router.push({ pathname: '/env/[id]/[instance]', params: { id: env.id, instance: inst.name } })}
            />
          )
        })}
      </ListSection>
      {picked ? <InstanceMenu key={picked.name} env={env} inst={picked} power={power} onClose={() => setMenuOf(null)} /> : null}
    </>
  )
}

const useStyles = makeStyles(() => ({
  loading: { paddingVertical: space[8], alignItems: 'center' },
}))
