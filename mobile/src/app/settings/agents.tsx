import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { Terminal } from '@/screens/Terminal'
import { useStrings } from '@/state/strings'
import { envPath } from '~/utils/envPath'
import { isProvider } from '~/types/chat'
import { refreshAgentModels } from '@/agents/models'
import type { Setup } from '@/remote/sessions'
import { useRouter } from 'expo-router'
import { CircleAlert, CircleCheck, CircleDashed, QrCode, Server } from 'lucide-react-native'
import { AGENTS, type AgentId } from '~/types/chat'
import type { AgentUsage } from '~/agents/types'
import { useTheme } from '@/theme'
import { AgentIcon, Banner, Button, EmptyState, ListRow, ListSection, Sheet, Spinner, haptic } from '@/ui'
import { hasUsage, readUsage } from '@/agents/usage'
import { backend } from '@/remote'
import type { AgentAuth } from '@/remote/auth'
import { useEnvs } from '@/state/envs'
import { SettingsPage } from '@/screens/settings/SettingsPage'
import { UsageGauge } from '@/screens/UsageGauge'
import { accountLine, resetText } from '@/screens/usageText'

/**
 * Agents: whether each agent CLI is signed in in an environment, and how much of its plan is
 * used. A confirmed install or sign-in runs in the CLI in the selected environment.
 */

interface Place { key: string; label: string; hostId: string; instance: string }

interface UsageState { loading: boolean; usage: AgentUsage | null; error: string | null }
const NO_USAGE: UsageState = { loading: false, usage: null, error: null }

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function AgentsScreen() {
  const t = useTheme()
  const router = useRouter()
  const tr = useStrings()
  const [setup, chooseSetup] = useState<Setup>()
  const [started, start] = useState(false)
  const envs = useEnvs(st => st.envs)
  const instances = useEnvs(st => st.instances)
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [auth, setAuth] = useState<AgentAuth[] | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [usage, setUsage] = useState<Partial<Record<AgentId, UsageState>>>({})
  const [refreshing, setRefreshing] = useState(false)
  const latest = useRef(0)

  // Where to look: every running instance (a joined environment is its one instance).
  const places = useMemo<Place[]>(() => envs.flatMap((e) => {
    if (e.joined) return [{ key: e.id, label: e.name, hostId: e.id, instance: e.joined.instance }]
    return (instances[e.id] ?? []).filter(i => i.state === 'running')
      .map(i => ({ key: `${e.id}/${i.name}`, label: `${e.name} · ${i.name}`, hostId: e.id, instance: i.name }))
  }), [envs, instances])
  const place = places.find(p => p.key === pickedKey) ?? places[0] ?? null

  // A server's instances are known once it has been opened; look them up when they are not.
  useEffect(() => {
    for (const e of envs) if (!e.joined && !useEnvs.getState().instances[e.id]) void useEnvs.getState().refresh(e.id).catch(() => {})
  }, [envs])

  const load = useCallback(async (p: Place | null) => {
    const run = ++latest.current
    setAuth(null)
    setAuthError(null)
    setUsage({})
    if (!p) return
    const env = useEnvs.getState().byId(p.hostId)
    if (!env) return
    let found: AgentAuth[]
    try {
      found = await backend.agentAuth(env, p.instance)
    } catch (e) {
      if (run === latest.current) setAuthError(messageOf(e))
      return
    }
    if (run !== latest.current) return
    setAuth(found)
    // Each signed-in agent's plan limits, side by side; a failure belongs to that agent only.
    for (const a of found.filter(x => x.installed && x.loggedIn && hasUsage(x.agent))) {
      setUsage(u => ({ ...u, [a.agent]: { loading: true, usage: null, error: null } }))
      readUsage(a.agent, p.hostId, p.instance).then(
        (value) => { if (run === latest.current) setUsage(u => ({ ...u, [a.agent]: { loading: false, usage: value, error: null } })) },
        (e) => { if (run === latest.current) setUsage(u => ({ ...u, [a.agent]: { loading: false, usage: null, error: messageOf(e) } })) },
      )
    }
  }, [])

  const placeKey = place?.key ?? null
  useEffect(() => { void load(place) }, [placeKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = async () => {
    setRefreshing(true)
    await load(place)
    setRefreshing(false)
  }

  if (!envs.length) {
    return (
      <SettingsPage id="agents">
        <EmptyState
          icon={Server}
          title="No environment yet"
          body="Agents run in an environment. Join one with a share code from Mango on your computer, then its agents show up here."
          action={<Button label="Join with a share code" icon={QrCode} onPress={() => router.push('/join')} />}
        />
      </SettingsPage>
    )
  }

  if (!place) {
    return (
      <SettingsPage id="agents">
        <EmptyState
          icon={CircleDashed}
          title="No running instance"
          body="An agent's sign-in lives in an environment's instance. Start one from Mango on your computer, or pull down to look again."
        />
      </SettingsPage>
    )
  }

  const path = envPath({ ...place, dir: '/home/agent' })
  const shared = !!envs.find(env => env.id === place.hostId)?.joined
  return (
    <SettingsPage id="agents" refreshing={refreshing} onRefresh={refresh}>
      {places.length > 1
        ? (
            <ListSection title={tr('Environment')} footer="Each environment keeps its own agent sign-ins.">
              <ListRow title={place.label} leading={<Server size={20} strokeWidth={1.75} color={t.colors.fgSubtle} />} onPress={() => setPicking(true)} />
            </ListSection>
          )
        : null}

      {authError ? <Banner tone="error" title={tr('Could not check the agents')} message={authError} action={<Button label={tr('Try again')} size="sm" onPress={() => void load(place)} />} /> : null}

      {!auth && !authError
        ? (
            <View style={{ alignItems: 'center', padding: 24 }}>
              <Spinner size={20} label={tr('Checking the agents')} />
            </View>
          )
        : null}

      {auth?.map(a => (
        <AgentSection
          key={a.agent}
          auth={a}
          usage={usage[a.agent] ?? NO_USAGE}
          onRetry={() => {
            setUsage(u => ({ ...u, [a.agent]: { loading: true, usage: null, error: null } }))
            readUsage(a.agent, place.hostId, place.instance).then(
              value => setUsage(u => ({ ...u, [a.agent]: { loading: false, usage: value, error: null } })),
              e => setUsage(u => ({ ...u, [a.agent]: { loading: false, usage: null, error: messageOf(e) } })),
            )
          }}
        />
      ))}

      <ListSection title={tr('Manage agents')} footer={shared ? tr('Only the owner can install components.') : place.label}>
        {auth?.flatMap(({ agent, installed }) => isProvider(agent) ? [] : [
          ...(!shared ? [<ListRow key={agent + 'install'} title={AGENTS[agent].name} detail={tr(installed ? 'Update' : 'Install')}
            onPress={() => chooseSetup({ agent, action: 'install' })} />] : []),
          ...(installed ? [<ListRow key={agent + 'login'} title={AGENTS[agent].name} detail={tr('Sign in')}
            onPress={() => chooseSetup({ agent, action: 'login' })} />] : []),
        ])}
      </ListSection>
      {setup ? <Sheet visible size="large" title={AGENTS[setup.agent].name + ' · ' + place.label} onClose={() => {
        chooseSetup(undefined)
        start(false)
        void load(place)
      }}>
        {started ? <Terminal setup={setup} path={path} onEnd={() => {
          void load(place)
          void refreshAgentModels(setup.agent, path, true)
        }} /> : <Button variant="primary" label={tr(setup.action === 'install' ? 'Run vendor installer' : 'Start CLI sign-in')} onPress={() => start(true)} />}
      </Sheet> : null}
      {backend.real ? null : <Banner title="Simulated" message="This preview has no SSH connection: the sign-ins and usage numbers are made up." />}

      <Sheet visible={picking} onClose={() => setPicking(false)} title={tr('Environment')}>
        <ListSection>
          {places.map(p => (
            <ListRow
              key={p.key}
              title={p.label}
              accessory={p.key === place.key ? 'check' : 'none'}
              onPress={() => { haptic('select'); setPickedKey(p.key); setPicking(false) }}
            />
          ))}
        </ListSection>
      </Sheet>
    </SettingsPage>
  )
}

/** One agent: its sign-in, then its plan's usage windows. */
function AgentSection({ auth, usage, onRetry }: { auth: AgentAuth; usage: UsageState; onRetry: () => void }) {
  const t = useTheme()
  const tr = useStrings()
  const name = AGENTS[auth.agent].name
  const mark = <AgentIcon agent={auth.agent} size={20} color={t.colors.fgMuted} />

  if (!auth.installed) {
    return (
      <ListSection title={name}>
        <ListRow title={tr('Not installed')} subtitleTone="faint" leading={mark} />
      </ListSection>
    )
  }
  if (!auth.loggedIn) {
    return (
      <ListSection title={name}>
        <ListRow
          title={tr('Not signed in')}
          subtitle={auth.detail && !/not logged in/i.test(auth.detail) ? auth.detail : undefined}
          leading={<CircleAlert size={20} strokeWidth={1.75} color={t.colors.ripeWaitingFg} />}
        />
      </ListSection>
    )
  }
  const windows = usage.usage?.windows ?? []
  // OpenCode is usable signed out (free models) and has no plan: it says what it is connected to.
  if (auth.agent === 'opencode') {
    return (
      <ListSection title={name}>
        <ListRow
          title={auth.opencodeGo ? 'OpenCode Go connected' : 'Ready to use'}
          subtitle={auth.account ?? undefined}
          leading={<CircleCheck size={20} strokeWidth={1.75} color={t.colors.ripeDoneFg} />}
        />
      </ListSection>
    )
  }
  return (
    <ListSection title={name} footer={usage.usage?.note}>
      <ListRow
        title={tr('Signed in')}
        subtitle={accountLine({ ...auth, plan: auth.plan ?? usage.usage?.plan ?? null }) || undefined}
        leading={<CircleCheck size={20} strokeWidth={1.75} color={t.colors.ripeDoneFg} />}
      />
      {usage.loading
        ? [<ListRow key="loading" leading={<View />} title="Reading usage" subtitleTone="faint" trailing={<Spinner size={16} label="Reading usage" />} />]
        : usage.error
          ? [<ListRow key="error" leading={<View />} title="Could not read usage" subtitle={usage.error} subtitleLines={3} subtitleTone="error" trailing={<Button label={tr('Try again')} size="sm" variant="ghost" onPress={onRetry} />} />]
          : windows.map(w => (
              <ListRow
                key={w.id}
                leading={<View />}
                title={w.label}
                subtitle={resetText(w.resetsAt) || undefined}
                trailing={<UsageGauge percent={w.percent} />}
              />
            ))}
    </ListSection>
  )
}
