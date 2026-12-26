<script setup lang="ts">
import type { EnvRemote } from '~/types/ipc'
import { useEnvironments } from '~/stores/environments'
import { useWorkspace } from '~/stores/workspace'

/**
 * "Where": this computer or an environment, for New project, Clone and Open folder in environment. A select
 * that lists the environments by server (the ones joined from a link last), refreshed when it opens.
 */
const props = defineProps<{
  modelValue: EnvRemote | null
  id?: string
  disabled?: boolean
  /** Environments only, without this computer. */
  remote?: boolean
  /** Shown while nothing is chosen, with `remote`. */
  placeholder?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [where: EnvRemote | null] }>()

const { t } = useI18n()
const ws = useWorkspace()
const envs = useEnvironments()

const state = computed(() => (props.modelValue ? envState(props.modelValue.hostId, props.modelValue.instance) : null))
/** Its state is said only when something is wrong or changing: a running environment needs no word. */
const text = computed(() => {
  if (!props.modelValue && props.remote) return ''
  const { label, sub } = whereLabel(props.modelValue)
  const off = state.value && ['off', 'moving', 'bad'].includes(state.value.tone) ? state.value.label : null
  return `${sub ? `${label} · ${sub}` : label}${off ? ` · ${off}` : ''}`
})
const items = computed(() => whereItems(
  props.modelValue,
  w => emit('update:modelValue', w),
  () => {
    ws.dialog = null
    envs.openView()
  },
).slice(props.remote ? 1 : 0))
onMounted(() => { if (!envs.loaded) envs.load().catch(() => {}) })
</script>

<template>
  <UiSelect :id="id" :items="items" :text="text" :placeholder="placeholder" :disabled="disabled" :label="t('project.where')" @click.capture="refreshEnvs()" />
</template>
