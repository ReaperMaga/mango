<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import EffortButton from '~/components/model/EffortButton.vue'
import ModelPicker from '~/components/model/ModelPicker.vue'
import type { AgentId } from '~/types/chat'
import type { ModelPickerProps } from '~/types/modelPicker'
import type { Choice } from '~/types/slices'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'

/**
 * An agent with its model as quiet text that opens the model menu, and its effort beside it. The slot says the model;
 * without one there is no button, and `toggle` opens the menu at another.
 */
const props = defineProps<{
  projectPath: string
  choice: Choice
  label: string
  /** The effort is its level alone: "High". */
  short?: boolean
  /** The effort is chosen elsewhere, or comes with another choice. */
  noEffort?: boolean
  follow?: ModelPickerProps['follow']
}>()
const emit = defineEmits<{ change: [choice: Choice]; follow: [] }>()
const models = useModels()
const providers = useProviders()
const picker = ref<InstanceType<typeof ModelPicker> | null>(null)
const open = ref(false)
const agents = computed(() => providers.offered(props.projectPath, props.choice.agent))
onMounted(() => void providers.load())
function pick(agent: AgentId, model: string) {
  const { effort } = props.choice
  const keep = agent === props.choice.agent && effort && models.efforts(agent, model, props.projectPath).includes(effort)
  emit('change', { agent, model, effort: keep ? effort : null })
}
defineExpose({ toggle: (at: HTMLElement) => picker.value?.toggle(at) })
</script>

<template>
  <template v-if="$slots.default">
    <UiButton variant="ghost" size="sm" class="sm" :title="open ? undefined : label" aria-haspopup="menu" :aria-expanded="open" @click="picker?.toggle($event.currentTarget as HTMLElement)">
      <slot /><ChevronDown class="btn__chev" aria-hidden="true" />
    </UiButton>
    <EffortButton v-if="!noEffort" :where="projectPath" :agent="choice.agent" :model="choice.model" :effort="choice.effort" :short="short" @pick="effort => emit('change', { ...choice, effort })" />
  </template>
  <ModelPicker ref="picker" :where="projectPath" :agents="agents" :agent="choice.agent" :model="choice.model" :follow="follow" @pick="pick" @follow="emit('follow')" @open="o => (open = o)" />
</template>

<style scoped>
.sm { flex: 0 1 auto; min-width: 0; }
</style>
