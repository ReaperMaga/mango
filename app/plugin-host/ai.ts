import { defineComponent, h, markRaw, type PropType } from 'vue'
import ModelField from '~/components/model/ModelField.vue'
import { call, isTauri } from '~/composables/useBackend'
import { t } from '~/i18n'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'
import { useWorkspace } from '~/stores/workspace'
import { AGENTS, type AgentId } from '~/types/chat'
import { ASKED, askFirst, askTarget } from '~/utils/runWorkspace'
import type { DisposableScope } from './scope'
import type { PluginAiApi, PluginModel } from './types'
import { openDialog } from './uiState'

// Only agents with a tool-free question path. Providers run through the local Claude CLI.
const available = (): AgentId[] => [...ASKED, ...useProviders().readyIds]
function list(agent: AgentId) {
  return useModels().listed(agent, null).filter(m => agent !== 'claude' || ['default', 'haiku', 'sonnet', 'opus', 'fable'].includes(m.id))
}
function supported({ agent, model }: PluginModel): boolean {
  return available().includes(agent as AgentId) && list(agent as AgentId).some(m => m.id === model)
}
function defaultModel(): PluginModel {
  const preferred = askTarget(useWorkspace().askModel)
  return supported(preferred) ? preferred : { agent: askFirst(useWorkspace().agents), model: 'default' }
}

const field = markRaw(defineComponent({
  props: { modelValue: { type: Object as PropType<PluginModel>, required: true }, disabled: Boolean },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () => {
      const { agent, model } = props.modelValue
      return h(ModelField, {
        agent: Object.hasOwn(AGENTS, agent) ? agent as AgentId : 'claude', model, list,
        // The plugin's dialog would stay over the settings.
        where: null, agents: available(), noEffort: true, noSettings: true, disabled: props.disabled,
        refresh: (agent: AgentId) => useModels().refreshHere(agent, true),
        onPick: (agent: AgentId, model: string) => emit('update:modelValue', { agent, model }),
      })
    }
  },
}))

export function pluginAi(pluginId: string, scope: DisposableScope, name = pluginId): PluginAiApi {
  return {
    defaultModel,
    ModelField: field,
    async ask({ agent, model, prompt, signal }) {
      signal?.throwIfAborted()
      if (scope.disposed || !supported({ agent, model })) throw new Error(t('plugins.assistant.model'))
      const size = new TextEncoder().encode(prompt).length
      if (!prompt.trim() || size > 192_000) throw new RangeError('Provide between 1 and 192000 bytes of text.')
      const confirmed = await openDialog({
        kind: 'confirm', pluginId,
        title: t('plugins.assistant.ask', { model: AGENTS[agent as AgentId].name + ' · ' + model }),
        body: isTauri() ? t('plugins.assistant.cost', { plugin: name, size }) : t('plugins.assistant.preview'),
        confirmLabel: t('plugins.assistant.send'),
      })
      if (!confirmed || scope.disposed || signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      const id = crypto.randomUUID()
      let done = false
      const cancel = () => { if (!done) void call('plugin_question_cancel', { id }).catch(() => {}) }
      const cleanup = scope.add(cancel)
      signal?.addEventListener('abort', cancel, { once: true })
      try {
        const answer = await call('plugin_question', { id, agent, model, prompt }).catch(e => {
          signal?.throwIfAborted()
          throw e
        })
        signal?.throwIfAborted()
        return answer
      } finally {
        done = true
        cleanup.dispose()
        signal?.removeEventListener('abort', cancel)
      }
    },
  }
}
