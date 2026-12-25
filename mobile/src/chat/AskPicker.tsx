import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { ArrowLeft } from 'lucide-react-native'
import { AGENTS, isProvider, type AgentId } from '~/types/chat'
import { parseEnvPath } from '~/utils/envPath'
import { askFor } from '~/utils/callAgent'
import { useAgentModels } from '@/agents/models'
import { useT } from '@/i18n'
import { backend } from '@/remote'
import { messageOf } from '@/screens/names'
import { useEnvs } from '@/state/envs'
import { space, useTheme } from '@/theme'
import { AgentIcon, Banner, Button, EmptyState, icon, IconButton, ListRow, ListSection, Sheet, Status } from '@/ui'

/** `/ask` picked from the commands: which agent, then which of its models. Writes the command into the message. */
export function AskPicker({ path, choose, close }: { path: string; choose: (value: string) => void; close: () => void }) {
  const t = useTheme()
  const tr = useT()
  const [agents, setAgents] = useState<AgentId[]>()
  const [selected, select] = useState<AgentId>()
  const [error, setError] = useState('')
  const [reads, setReads] = useState(0)
  const at = parseEnvPath(path)
  const hostId = at?.hostId
  const instance = at?.instance
  const env = useEnvs(s => s.envs.find(e => e.id === hostId))
  const catalog = useAgentModels(selected ?? 'codex', path, 'default', !!selected)

  useEffect(() => {
    if (!env || !instance) return
    let alive = true
    backend.agentsInstalled(env, instance).then(
      (list) => { if (alive) setAgents(list.filter(a => !isProvider(a))) },
      (e) => { if (alive) setError(messageOf(e)) },
    )
    return () => { alive = false }
  }, [env, instance, reads])
  const retry = useCallback(() => { setError(''); setReads(n => n + 1) }, [])

  const reading = (
    <View style={{ paddingVertical: space[3] }}><Status label={tr('common.actions.loading')} tone="busy" /></View>
  )
  const whom = () => {
    if (!env) return <EmptyState title={tr('m.tools.envGone')} body={tr('m.tools.envGoneHint')} />
    if (error) return <Banner tone="error" message={error} action={<Button label={tr('common.actions.retry')} size="sm" onPress={retry} />} />
    if (!agents) return reading
    if (!agents.length) return <EmptyState title={tr('m.tools.noAgents')} body={tr('m.tools.noAgentsHint')} />
    return (
      <ListSection>
        {agents.map(a => <ListRow key={a} title={AGENTS[a].name} leading={<AgentIcon agent={a} size={icon.size} color={t.colors.fgSubtle} />} onPress={() => select(a)} />)}
      </ListSection>
    )
  }
  return (
    <Sheet
      visible
      title={selected ? tr('chat.commands.askAgent', { agent: AGENTS[selected].name }) : tr('chat.run.askWhom')}
      action={selected ? <IconButton icon={ArrowLeft} label={tr('common.actions.back')} onPress={() => select(undefined)} /> : undefined}
      onClose={close}
    >
      {!selected
        ? whom()
        : catalog.loading
          ? reading
          : (
              <ListSection>
                {catalog.models.map(model => (
                  <ListRow
                    key={model.id}
                    title={model.label}
                    accessory="none"
                    onPress={() => choose(askFor(selected, model.id === 'default' ? undefined : model.id))}
                  />
                ))}
              </ListSection>
            )}
    </Sheet>
  )
}
