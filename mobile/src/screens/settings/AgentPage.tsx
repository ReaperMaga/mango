import { useState } from 'react'
import { View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import { AGENTS, type AgentId, type CliAgentId } from '~/types/chat'
import { envPath } from '~/utils/envPath'
import { forgetProjectAnswers, refreshAgentModels } from '@/agents/models'
import { hasUsage } from '@/agents/usage'
import { useNow } from '@/chat/time'
import { useT, type Translate } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { makeStyles, space } from '@/theme'
import { backend } from '@/remote'
import { AGENT_HOME, isOwner } from '@/remote/shell'
import type { Setup } from '@/remote/sessions'
import { Badge, Banner, Button, edge, EmptyState, line, ListRow, ListSection, Select, Sheet, Status, Text } from '@/ui'
import { ScreenScroll } from '@/screens/Screen'
import type { Place } from '@/screens/places'
import { Terminal } from '@/screens/Terminal'
import { UsageGauge } from '@/screens/UsageGauge'
import { limitLabel, resetText } from '@/screens/usageText'
import {
  agentView, checkAgents, limitsId, opencodeAccount, placeId, placeLabel, planOf, readLimits, setupCommand, signedOutNote,
  useAgentPlace, useAgentStates, type AgentView, type Wanted,
} from './AgentPlaces'
import { settingsHref } from './sections'

type AgentSetup = Extract<Setup, { agent: CliAgentId }>
type Shown = ReturnType<typeof useAgentPlace>

/** Which environment's agents are shown, when there are several. */
export function PlaceSelect({ at }: { at: Shown }) {
  const tr = useT()
  // One that was asked for and does not run stays the one asked about, with the others to choose from.
  const elsewhere = !at.place && at.where.kind !== 'looking' && at.places.length > 0
  if (at.places.length < 2 && !elsewhere) return null
  return (
    <Select
      label={tr('envs.tool.title')}
      hint={tr('m.device.ownSignIns')}
      placeholder={tr('common.actions.choose')}
      options={at.places.map(p => ({ value: placeId(p), label: placeLabel(p) }))}
      value={at.place && placeId(at.place)}
      onChange={(id) => {
        const p = at.places.find(x => placeId(x) === id)
        if (p) at.want({ env: p.env.id, instance: p.instance })
      }}
    />
  )
}

/** Why there is no agent to show: no environment, none running, one that cannot be reached, or still looking. */
export function Nowhere({ at }: { at: Shown }) {
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const { where } = at
  switch (where.kind) {
    case 'at': return null
    case 'looking': return <Status label={tr('m.device.lookingForEnvs')} tone="busy" style={s.alone} />
    case 'failed':
      return (
        <Banner
          tone="error"
          title={`${where.env.name} · ${tr('m.tools.cantConnect')}`}
          message={sayText(where.message, tr)}
          action={<Button label={tr('common.actions.retry')} size="sm" onPress={() => { void at.again() }} />}
        />
      )
    case 'none':
      return (
        <EmptyState
          title={tr('m.device.noEnv')}
          body={tr('m.device.noEnvHint')}
          action={<Button label={tr('m.home.joinTitle')} variant="primary" onPress={() => router.push('/join')} />}
        />
      )
    case 'stopped':
      return (
        <EmptyState
          title={tr(where.asked ? 'm.device.notRunning' : 'm.device.noneRunning')}
          body={tr('m.device.notRunningHint')}
          action={<Button label={tr('m.device.openEnvs')} onPress={() => router.push(settingsHref('environments'))} />}
        />
      )
  }
}

/** The check of an environment's agents did not work, and the way to try again. */
export function CheckFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  const tr = useT()
  return (
    <Banner
      tone="error"
      title={tr('agents.cli.checkFailed')}
      message={message}
      action={<Button label={tr('common.actions.retry')} size="sm" onPress={onRetry} />}
    />
  )
}

/** Where an agent stands, in a dot and a word. OpenCode needs no sign-in, so it is ready instead. */
export function AgentStatus({ agent, view }: { agent: AgentId; view: AgentView }) {
  const tr = useT()
  switch (view) {
    case 'in': return <Status label={tr(agent === 'opencode' ? 'm.settings.ready' : 'agents.cli.signedIn')} tone="good" />
    case 'out': return <Status label={tr('agents.cli.notSignedIn')} tone="warn" />
    case 'missing': return <Status label={tr('agents.cli.notInstalled')} />
    case 'failed': return <Status label={tr('agents.cli.checkFailed')} tone="bad" />
    case 'checking': return <Status label={tr('agents.page.checking')} tone="busy" />
  }
}

/**
 * One agent in one environment (the desktop's `SettingsAgentRow`): who is signed in, how much of the plan is used, and
 * its command-line tool. Sign-in and the installer are the vendor's own, run in a terminal in that environment.
 */
export function AgentPage({ agent, wanted }: { agent: CliAgentId; wanted: Wanted }) {
  const tr = useT()
  const s = useStyles()
  const at = useAgentPlace(wanted)
  const { place } = at
  const known = useAgentStates(st => (place ? st.agents[placeId(place)] : undefined))
  const limits = useAgentStates(st => (place ? st.limits[limitsId(place, agent)] : undefined))
  const [refreshing, setRefreshing] = useState(false)
  const [setup, setSetup] = useState<AgentSetup | null>(null)

  const name = AGENTS[agent].name
  const view = agentView(known, agent)
  const auth = known?.agents?.find(a => a.agent === agent)
  const refresh = async () => {
    setRefreshing(true)
    try { await at.again() } finally { setRefreshing(false) }
  }
  const signIn = () => setSetup({ agent, action: 'login' })
  const install = () => setSetup({ agent, action: 'install' })
  // One someone shared is theirs: what is installed there is the owner's to decide.
  const owner = !!place && isOwner(place.env)

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={() => { void refresh() }}>
      <Stack.Screen options={{ title: name }} />
      <PlaceSelect at={at} />
      <Nowhere at={at} />

      {place && view === 'failed' ? <CheckFailed message={sayText(known!.error!, tr)} onRetry={() => { void at.again() }} /> : null}
      {place && view === 'checking' ? <Status label={tr('agents.cli.checkingSignIn')} tone="busy" style={s.alone} /> : null}

      {place && auth && view === 'out'
        ? (
            <ListSection title={tr('agents.page.account')}>
              <ListRow
                title={tr('agents.cli.notSignedIn')}
                subtitle={signedOutNote(auth)}
                subtitleLines={3}
                trailing={<Button label={tr('common.actions.signIn')} variant="primary" size="sm" onPress={signIn} />}
              />
            </ListSection>
          )
        : null}

      {place && auth && view === 'in'
        ? (
            <ListSection title={tr('agents.page.account')}>
              {agent === 'opencode'
                ? <ListRow title={opencodeAccount(auth) || name} titleLines={3} trailing={<AgentStatus agent={agent} view={view} />} />
                : (
                    <>
                      <ListRow title={auth.account ?? name} titleLines={2} trailing={<AgentStatus agent={agent} view={view} />} />
                      <PlanRow plan={planOf(auth, limits)} name={name} method={auth.method} pending={!limits || limits.loading} tr={tr} />
                      {auth.organization ? <ListRow title={tr('agents.subscription.organization')} detail={auth.organization} /> : null}
                      {auth.method ? <ListRow title={tr('agents.subscription.method')} detail={auth.method} /> : null}
                    </>
                  )}
              <ListRow title={tr(agent === 'opencode' ? 'agents.cli.connectAnother' : 'agents.row.switchAccount')} onPress={signIn} />
            </ListSection>
          )
        : null}

      {place && auth && view === 'in' && hasUsage(agent) && (agent !== 'opencode' || auth.opencodeGo || limits?.usage?.windows.length)
        ? <Limits place={place} agent={agent} />
        : null}

      {place && auth
        ? (
            <ListSection title={tr('agents.page.cli')} footer={owner ? undefined : tr('m.envs.ownerInstalls')}>
              <ListRow
                title={tr(auth.installed ? 'agents.cli.installed' : 'agents.cli.notInstalled')}
                subtitle={auth.version ? tr('agents.page.version', { version: auth.version }) : undefined}
                trailing={!owner
                  ? undefined
                  : auth.installed
                    ? <Button label={tr('agents.row.update')} size="sm" onPress={install} />
                    : <Button label={tr('common.actions.install')} variant="primary" size="sm" onPress={install} />}
              />
            </ListSection>
          )
        : null}

      {backend.real ? null : <Banner title={tr('shell.usage.simulated')} message={tr('m.device.simulatedAgents')} />}
      {setup && place ? <SetupSheet key={`${placeId(place)} ${setup.action}`} setup={setup} place={place} onClose={() => setSetup(null)} /> : null}
    </ScreenScroll>
  )
}

/** The plan, or that the sign-in has none; nothing while the limits may still name it. */
function PlanRow({ plan, name, method, pending, tr }: { plan: string | null; name: string; method: string | null; pending: boolean; tr: Translate }) {
  if (plan) return <ListRow title={tr('agents.subscription.plan', { plan })} subtitle={tr('agents.subscription.planNote', { name })} subtitleLines={2} />
  if (pending) return null
  return (
    <ListRow
      title={tr('agents.subscription.none')}
      subtitle={method ? tr('agents.subscription.noneMethod', { method }) : tr('agents.subscription.noneNote')}
      subtitleLines={3}
    />
  )
}

/** How much of the plan's limits is used, and when each starts over. */
function Limits({ place, agent }: { place: Place; agent: AgentId }) {
  const tr = useT()
  const s = useStyles()
  const now = useNow(15_000)
  const limits = useAgentStates(st => st.limits[limitsId(place, agent)])
  const { usage = null, error = null, loading = true } = limits ?? {}
  const name = AGENTS[agent].name
  return (
    <ListSection
      title={tr('shell.usage.title')}
      aside={usage && loading ? <Badge label={tr('shell.usage.readingNow')} /> : undefined}
      footer={error ? undefined : [usage?.windows.length && usage.note ? sayText(usage.note, tr) : null, tr('agents.usage.free')].filter(Boolean).join(' ')}
    >
      {error
        ? (
            <Banner
              tone="error"
              title={tr('m.usage.limitsFailed')}
              message={sayText(error, tr)}
              action={<Button label={tr('common.actions.retry')} size="sm" onPress={() => { void readLimits(place, agent, true) }} />}
            />
          )
        : !usage
            ? <Status label={tr('shell.usage.readingNow')} tone="busy" style={s.inList} />
            : usage.windows.length
              ? usage.windows.map((w) => {
                  const window = limitLabel(w)
                  return (
                    <ListRow
                      key={w.id}
                      title={window}
                      subtitle={resetText(w.resetsAt, now) || undefined}
                      trailing={<UsageGauge percent={w.percent} label={tr('shell.usage.meter', { agent: name, window })} />}
                    />
                  )
                })
              : <Text variant="bodySm" tone="muted" style={s.inList}>{usage.note ? sayText(usage.note, tr) : tr('agents.usage.none')}</Text>}
    </ListSection>
  )
}

/** The vendor's installer or sign-in: first what it will do and the command, then its terminal, then how it went. */
function SetupSheet({ setup, place, onClose }: { setup: AgentSetup; place: Place; onClose: () => void }) {
  const tr = useT()
  const s = useStyles()
  /** Counts the tries, so that each has a terminal of its own; 0 before the first. */
  const [attempt, setAttempt] = useState(0)
  const [ended, setEnded] = useState(false)
  const known = useAgentStates(st => st.agents[placeId(place)])
  const { agent, action } = setup
  const { name } = AGENTS[agent]
  const path = envPath({ hostId: place.env.id, instance: place.instance, dir: AGENT_HOME })
  const start = () => { setEnded(false); setAttempt(n => n + 1) }

  const view = agentView(known, agent)
  const done = action === 'login' ? view === 'in' : view !== 'missing'
  return (
    <Sheet
      visible
      size={attempt ? 'large' : 'auto'}
      title={tr(action === 'login' ? 'agents.cli.signInTo' : view === 'missing' ? 'agents.cli.installNamed' : 'agents.cli.updateNamed', { name })}
      onClose={() => {
        onClose()
        // It may have got somewhere before it was closed.
        if (attempt && !ended) void checkAgents(place, true)
      }}
    >
      {attempt
        ? (
            <View style={s.setup}>
              {ended
                ? known?.loading
                  ? <Status label={tr('agents.page.checking')} tone="busy" />
                  : view === 'failed'
                    ? <CheckFailed message={sayText(known?.error ?? '', tr)} onRetry={() => { void checkAgents(place, true) }} />
                    : done
                      ? <Status label={tr(action === 'login' ? 'agents.cli.signedIn' : 'agents.cli.installed')} tone="good" />
                      : (
                          <View style={s.outcome}>
                            <Status label={action === 'login' ? tr('agents.cli.signInUnfinished') : tr('m.device.installUnfinished', { name })} tone="bad" style={s.grow} />
                            <Button label={tr('common.actions.retry')} size="sm" onPress={start} />
                          </View>
                        )
                : null}
              <Terminal
                key={attempt}
                path={path}
                setup={setup}
                onEnd={() => {
                  setEnded(true)
                  void checkAgents(place, true)
                  forgetProjectAnswers(agent, path)
                  void refreshAgentModels(agent, path, true)
                }}
              />
            </View>
          )
        : (
            <View style={s.setup}>
              <Text variant="bodySm" tone="muted">
                {tr(action === 'login' ? 'm.device.beforeSignIn' : 'm.device.beforeInstall', { name, place: placeLabel(place) })}
              </Text>
              <View style={s.command}><Text variant="code" selectable>{setupCommand(setup)}</Text></View>
              <Button label={tr(action === 'login' ? 'm.device.startSignIn' : view === 'missing' ? 'common.actions.install' : 'agents.row.update')} variant="primary" block onPress={start} />
            </View>
          )}
    </Sheet>
  )
}

const useStyles = makeStyles(t => ({
  alone: { paddingVertical: space[2] },
  inList: { paddingHorizontal: edge.start, paddingVertical: space[2] },
  setup: { gap: space[4] },
  outcome: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  grow: { flexGrow: 1, maxWidth: '100%' },
  command: {
    padding: space[3],
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgInset,
  },
}))
