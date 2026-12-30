import { useModels } from '~/stores/models'
import { AGENTS, type AgentId } from '~/types/chat'
import type { ModelPickerProps } from '~/types/modelPicker'
import { effortRows, effortText, effortWord, type EffortChoice } from '~/utils/effort'

export interface EffortOf {
  agent: AgentId
  model: string
  effort?: string | null
  /** Where the agent runs, as the model stores take it: its CLI there says which levels there are. */
  where: string | null
  /** What "Default" stands for, when a setting further up decides it. */
  defaults?: ModelPickerProps['defaults']
  ownDefault?: EffortChoice['ownDefault']
}

/** The effort levels of a model, for the button and the menu that choose one. No rows: the model has none to choose. */
export function useEffortLevels(of: () => EffortOf, set: (effort: string | null) => void) {
  const models = useModels()
  const choice = computed<EffortChoice>(() => {
    const { agent, model, effort, where, defaults, ownDefault } = of()
    const stands = model === 'default' ? defaults?.(agent) : null
    const runs = models.find(agent, stands?.model ?? model, where)
    return { agentName: AGENTS[agent].name, levels: runs?.efforts ?? [], preset: stands?.effort ?? runs?.defaultEffort ?? null, effort: effort ?? null, ownDefault }
  })
  return {
    rows: computed(() => effortRows(choice.value, set)),
    word: computed(() => effortWord(choice.value)),
    text: computed(() => effortText(choice.value)),
    short: computed(() => effortText(choice.value, true)),
  }
}
