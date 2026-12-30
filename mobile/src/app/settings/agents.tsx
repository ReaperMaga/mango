import { useState } from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { AGENTS } from '~/types/chat'
import { useNow } from '@/chat/time'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { useTheme } from '@/theme'
import { AgentIcon, Banner, icon, ListRow, ListSection } from '@/ui'
import { backend } from '@/remote'
import { usePrefs } from '@/state/prefs'
import { PHONE_AGENTS } from '@/state/prefsModel'
import { AgentStatus, CheckFailed, Nowhere, PlaceSelect } from '@/screens/settings/AgentPage'
import { agentLine, agentView, limitsId, placeId, useAgentPlace, useAgentStates } from '@/screens/settings/AgentPlaces'
import { SettingsPage } from '@/screens/settings/SettingsPage'

/**
 * Settings > Agents (the desktop's `SettingsAgents`): the agents of one environment, a row each with its sign-in, plan
 * and fullest limit. `env` and `instance` name the environment to start with. Every row opens the agent's own page.
 */
export default function AgentsSettings() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const now = useNow()
  const mode = usePrefs(st => st.defaultMode)
  const { env, instance } = useLocalSearchParams<{ env?: string; instance?: string }>()
  const at = useAgentPlace({ env, instance })
  const { place } = at
  const known = useAgentStates(st => (place ? st.agents[placeId(place)] : undefined))
  const limits = useAgentStates(st => st.limits)
  const [refreshing, setRefreshing] = useState(false)
  const refresh = async () => {
    setRefreshing(true)
    try { await at.again() } finally { setRefreshing(false) }
  }

  return (
    <SettingsPage id="agents" refreshing={refreshing} onRefresh={() => { void refresh() }}>
      <ListSection>
        <ListRow title={tr('behavior.newChats')} subtitle={tr('behavior.permissions.label')} detail={tr(`general.modes.${mode}.label`)} onPress={() => router.push('/settings/chats')} />
      </ListSection>
      <PlaceSelect at={at} />
      <Nowhere at={at} />
      {place && known?.error ? <CheckFailed message={sayText(known.error, tr)} onRetry={() => { void at.again() }} /> : null}
      {place && !known?.error
        ? (
            <ListSection>
              {PHONE_AGENTS.map((agent) => {
                const auth = known?.agents?.find(a => a.agent === agent)
                const view = agentView(known, agent)
                return (
                  <ListRow
                    key={agent}
                    title={AGENTS[agent].name}
                    titleTone={view === 'missing' ? 'muted' : 'fg'}
                    subtitle={agentLine(auth, limits[limitsId(place, agent)], now)}
                    subtitleLines={2}
                    leading={<AgentIcon agent={agent} size={icon.size} color={t.colors.fgSubtle} />}
                    trailing={<AgentStatus agent={agent} view={view} />}
                    onPress={() => router.push({ pathname: '/settings/agent', params: { agent, env: place.env.id, instance: place.instance } })}
                  />
                )
              })}
            </ListSection>
          )
        : null}
      {backend.real ? null : <Banner title={tr('shell.usage.simulated')} message={tr('m.device.simulatedAgents')} />}
    </SettingsPage>
  )
}
