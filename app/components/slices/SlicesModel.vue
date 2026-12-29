<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import ModelPicker from '~/components/model/ModelPicker.vue'
import type { AgentId } from '~/types/chat'
import type { Choice } from '~/types/slices'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'

/** An agent with its model and effort as quiet text that opens the model picker. The slot says it. */
const props = defineProps<{ projectPath: string; choice: Choice; label: string }>()
const emit = defineEmits<{ change: [choice: Choice] }>()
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
  <UiButton v-if="$slots.default" variant="ghost" size="sm" class="sm" :title="label" aria-haspopup="dialog" :aria-expanded="open" @click="picker?.toggle($event.currentTarget as HTMLElement)">
    <slot /><ChevronDown class="btn__chev" aria-hidden="true" />
  </UiButton>
  <ModelPicker ref="picker" :where="projectPath" :agents="agents" :agent="choice.agent" :model="choice.model" :effort="choice.effort" @pick="pick" @effort="effort => emit('change', { ...choice, effort })" @open="o => (open = o)" />
</template>

<style scoped>
.sm { flex: 0 1 auto; min-width: 0; }
</style>
