import { AGENTS, type AgentId } from '~/types/chat'
import type { OrchestrationDefaults } from '~/types/orchestration'
import { useAgentModels } from '@/agents/models'
import { useT } from '@/i18n'
import { PHONE_AGENTS } from '@/state/prefsModel'
import { useTheme } from '@/theme'
import { AgentIcon, icon, Select } from '@/ui'
import { useTeamWords } from './useTeamWords'

/** A list this long gets a search. */
const MANY = 12

/**
 * What a member of the team runs on (the desktop's `OrchestratorRunPicker`): the agent, its models as the environment's
 * CLI lists them, and the efforts the chosen one takes. Providers are the desktop's: their keys never reach a phone.
 */
export function RunPicker({ path, value, onChange, installed }: {
  path: string
  value: OrchestrationDefaults
  onChange: (value: { agent: AgentId; model: string; effort: string | null }) => void
  /** The CLIs there, once known: the others say that they are missing. */
  installed?: readonly AgentId[] | null
}) {
  const t = useTheme()
  const tr = useT()
  const { effortName } = useTeamWords(path)
  const { agent, model } = value
  const effort = value.effort ?? null
  const catalog = useAgentModels(agent, path, model, true)
  const name = AGENTS[agent].name
  const efforts = catalog.current?.efforts ?? []
  const levels = effort && !efforts.includes(effort) ? [...efforts, effort] : efforts
  const models = catalog.models.map(m => ({
    value: m.id,
    label: m.id === 'default' ? tr('orchestrator.picker.defaultModel') : m.label,
    hint: m.id === 'default' ? tr('chat.run.agentsChoice', { agent: name }) : undefined,
  }))
  if (!catalog.current) models.push({ value: model, label: catalog.label, hint: undefined })
  const pickModel = (id: string) => {
    const takes = catalog.models.find(m => m.id === id)?.efforts ?? []
    onChange({ agent, model: id, effort: effort && takes.includes(effort) ? effort : null })
  }
  return (
    <>
      <Select
        label={tr('orchestrator.picker.agent')}
        value={agent}
        options={[...new Set([...PHONE_AGENTS, agent])].map(a => ({
          value: a,
          label: AGENTS[a].name,
          leading: <AgentIcon agent={a} size={icon.size} color={t.colors.fgSubtle} />,
          hint: installed && !installed.includes(a) ? tr('orchestrator.picker.notInstalled') : undefined,
        }))}
        // Another agent has other models: it starts on its own choice.
        onChange={(a) => { if (a !== agent) onChange({ agent: a, model: 'default', effort: null }) }}
      />
      <Select
        label={tr('orchestrator.picker.model')}
        hint={catalog.failed ? tr('m.composer.modelsFailed') : undefined}
        value={model}
        options={models}
        search={models.length > MANY ? tr('orchestrator.picker.model') : undefined}
        onChange={pickModel}
      />
      {levels.length
        ? (
            <Select
              label={tr('orchestrator.picker.effort')}
              value={effort ?? ''}
              options={[
                { value: '', label: tr('orchestrator.picker.defaultEffort'), hint: tr('chat.effort.configured', { agent: name }) },
                ...levels.map(level => ({ value: level, label: effortName(level) })),
              ]}
              onChange={level => onChange({ agent, model, effort: level || null })}
            />
          )
        : null}
    </>
  )
}
