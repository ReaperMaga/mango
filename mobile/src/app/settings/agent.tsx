import { Redirect, useLocalSearchParams } from 'expo-router'
import { isProvider, type CliAgentId } from '~/types/chat'
import { AgentPage } from '@/screens/settings/AgentPage'
import { PHONE_AGENTS } from '@/state/prefsModel'

const isCli = (id: string | undefined): id is CliAgentId => PHONE_AGENTS.some(a => a === id && !isProvider(a))

/** One agent's page: `?agent=` with the environment to show as `env` (`Env.id`) and `instance` (`Instance.name`); without them, the first that runs. */
export default function AgentSettings() {
  const { agent, env, instance } = useLocalSearchParams<{ agent?: string; env?: string; instance?: string }>()
  if (!isCli(agent)) return <Redirect href="/settings/agents" />
  return <AgentPage key={[agent, env, instance].join(' ')} agent={agent} wanted={{ env, instance }} />
}
