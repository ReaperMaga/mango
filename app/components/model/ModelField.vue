<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type ModelPicker from './ModelPicker.vue'
import { useEffortLevels } from '~/composables/effortLevels'
import { useModels } from '~/stores/models'
import { AGENTS, type AgentId } from '~/types/chat'
import type { ModelFieldProps, ModelPickerProps } from '~/types/modelPicker'

/**
 * The field for an agent and its model, and beside it the one for the effort, where the model has levels. "Default" is
 * a choice of its own in both: it says what it comes to now. On a settings row `labelledby` is the row's label id; elsewhere
 * `label` names it.
 */
const props = withDefaults(defineProps<ModelFieldProps & { labelledby?: string; label?: string; id?: string; disabled?: boolean }>(), { effort: null })
const emit = defineEmits<{ pick: [agent: AgentId, model: string]; effort: [effort: string | null]; follow: []; leave: [] }>()

const { t } = useI18n()
const models = useModels()
const picker = ref<InstanceType<typeof ModelPicker> | null>(null)
const open = ref(false)
const uid = useId()

const text = computed(() => {
  const { agent, model, where, follow } = props
  if (follow?.on) return t('settings.projects.defaultIs', { value: follow.now })
  if (model !== 'default') return models.label(agent, model, where)
  const runs = models.real(agent, props.defaults?.(agent)?.model ?? model, where)
  return runs === 'default' ? models.label(agent, model, where) : t('settings.projects.defaultIs', { value: models.label(agent, runs, where) })
})
const { rows, word, text: effortText } = useEffortLevels(() => ({ ...props, ownDefault: true }), effort => emit('effort', effort))
const hasEffort = computed(() => !props.noEffort && !props.follow?.on && rows.value.length > 0)

const pickerProps = computed<ModelPickerProps>(() => {
  const { labelledby: _l, label: _n, id: _i, disabled: _d, effort: _e, noEffort: _o, ...rest } = props
  return { ...rest, ownDefault: true }
})
</script>

<template>
  <div class="mf">
    <button
      :id="id ?? uid"
      type="button"
      class="m-box mf__model"
      :class="{ 'is-off': disabled }"
      :disabled="disabled"
      :title="open ? undefined : `${AGENTS[agent].name}: ${text}`"
      :aria-labelledby="labelledby ? `${labelledby} ${id ?? uid}` : undefined"
      :aria-label="labelledby ? `${AGENTS[agent].name}, ${text}` : [label, AGENTS[agent].name, text].filter(Boolean).join(', ')"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="picker?.toggle($event.currentTarget as HTMLElement)"
    >
      <UiAgentIcon :agent="agent" /><span class="m-box__v">{{ text }}</span><ChevronDown aria-hidden="true" />
    </button>
    <UiSelect v-if="hasEffort" class="mf__effort" :items="rows" :text="effortText" :label="t('chat.effort.is', { level: word })" :disabled="disabled" />
    <ModelPicker
      ref="picker"
      v-bind="pickerProps"
      @pick="(a, m) => emit('pick', a, m)"
      @follow="emit('follow')"
      @leave="emit('leave')"
      @open="o => (open = o)"
    />
  </div>
</template>

<style>
/* Not scoped, and weak: what it stands in may give it another width. In a narrow one the effort goes below the model. */
.mf { display: flex; flex-wrap: wrap; gap: 8px; }
:where(.mf) { width: 440px; max-width: 100%; }
.mf > .mf__model { flex: 1000 1 184px; width: auto; }
/* Next to the model it keeps its width; on a line of its own it is as wide as the model above it. */
.mf > .mf__effort { flex: 1 1 200px; width: auto; }
/* On a settings row the text keeps room to be read, and the fields take what is left of their width. */
.m-set:not(.is-stacked):has(> .m-set__c > .mf) { grid-template-columns: minmax(240px, 1fr) minmax(0, 440px); }
</style>
