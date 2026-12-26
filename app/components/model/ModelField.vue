<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type ModelPicker from './ModelPicker.vue'
import { useModels } from '~/stores/models'
import { AGENTS, EFFORT_LABELS, type AgentId } from '~/types/chat'
import type { ModelPickerProps } from '~/types/modelPicker'

/**
 * A field for an agent, its model and its effort: one choice, shown as the agent's mark and "Opus · High", made in the
 * model picker. On a settings row `labelledby` is the row's label id; elsewhere `label` names it.
 */
const props = withDefaults(defineProps<ModelPickerProps & { labelledby?: string; label?: string; id?: string; disabled?: boolean }>(), { effort: null })
const emit = defineEmits<{ pick: [agent: AgentId, model: string]; effort: [effort: string | null]; follow: []; leave: [] }>()

const { t } = useI18n()
const models = useModels()
const picker = ref<InstanceType<typeof ModelPicker> | null>(null)
const open = ref(false)
const uid = useId()

const chosen = computed(() => {
  const effort = props.effort && (EFFORT_LABELS[props.effort] ? t(`chat.effort.levels.${props.effort}`) : props.effort)
  return [models.label(props.agent, props.model, props.where), effort].filter(Boolean).join(' · ')
})
const text = computed(() => (props.follow?.on ? t('settings.projects.defaultIs', { value: props.follow.now }) : chosen.value))

const pickerProps = computed<ModelPickerProps>(() => {
  const { labelledby: _l, label: _n, id: _i, disabled: _d, ...rest } = props
  return rest
})
</script>

<template>
  <div class="mf">
    <button
      :id="id ?? uid"
      type="button"
      class="m-box"
      :class="{ 'is-off': disabled }"
      :disabled="disabled"
      :title="`${AGENTS[agent].name}: ${text}`"
      :aria-labelledby="labelledby ? `${labelledby} ${id ?? uid}` : undefined"
      :aria-label="labelledby ? `${AGENTS[agent].name}, ${text}` : [label, AGENTS[agent].name, text].filter(Boolean).join(', ')"
      aria-haspopup="dialog"
      :aria-expanded="open"
      @click="picker?.toggle($event.currentTarget as HTMLElement)"
    >
      <UiAgentIcon :agent="agent" /><span class="m-box__v">{{ text }}</span><ChevronDown aria-hidden="true" />
    </button>
    <ModelPicker
      ref="picker"
      v-bind="pickerProps"
      @pick="(a, m) => emit('pick', a, m)"
      @effort="e => emit('effort', e)"
      @follow="emit('follow')"
      @leave="emit('leave')"
      @open="o => (open = o)"
    />
  </div>
</template>

<style>
/* Not scoped, and weak: what it stands in may give it another width. */
:where(.mf) { width: 264px; max-width: 100%; }
.mf > .m-box { width: 100%; }
</style>
