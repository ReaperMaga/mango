import { useState, useEffect } from 'react'
import { AGENTS, isProvider, type AgentId } from '~/types/chat'
import { parseEnvPath } from '~/utils/envPath'
import { askFor } from '~/utils/callAgent'
import { useAgentModels } from '@/agents/models'
import { backend } from '@/remote'
import { useEnvs } from '@/state/envs'
import { useStrings } from '@/state/strings'
import { messageOf } from '@/screens/names'
import { Sheet, ListSection, ListRow, Spinner, Banner } from '@/ui'

export function AskPicker({ path, choose, close }: { path: string; choose: (value: string) => void; close: () => void }) {
  const [agents, setAgents] = useState<AgentId[]>()
  const [selected, select] = useState<AgentId>()
  const [error, setError] = useState('')
  const tr = useStrings()
  const catalog = useAgentModels(selected ?? 'codex', path, 'default', !!selected)
  useEffect(() => {
    const at = parseEnvPath(path)
    const env = at && useEnvs.getState().byId(at.hostId)
    if (!at || !env) { setAgents([]); return }
    void backend.agentsInstalled(env, at.instance).then(list => setAgents(list.filter(a => !isProvider(a))), e => setError(messageOf(e)))
  }, [path])
  return <Sheet visible title={'/ask · ' + (selected ? AGENTS[selected].name : tr('Agent'))} onClose={close}>
    {error ? <Banner message={error} /> : !agents || catalog.loading ? <Spinner label={tr('Reading…')} />
      : selected ? <ListSection title={tr('Model')}>
        {catalog.models.map(model => <ListRow key={model.id} title={model.label}
          onPress={() => choose(askFor(selected, model.id === 'default' ? undefined : model.id))} />)}
      </ListSection> : <ListSection>
        {agents.length ? agents.map(a => <ListRow key={a} title={AGENTS[a].name} onPress={() => select(a)} />)
          : <ListRow title={tr('No agents installed')} />}
      </ListSection>}
  </Sheet>
}
