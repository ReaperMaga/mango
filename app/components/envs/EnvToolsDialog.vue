<script setup lang="ts">
import type { EnvComponentId, EnvVersions } from '~/types/ipc'
import { type EnvAt, installTools, placeOf } from '~/composables/envActions'
import { toolRows } from '~/composables/envView'
import { envLabels } from '~/composables/envProjects'
import { effectiveComponents, envComponentName, useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import EnvToolPicker from './EnvToolPicker.vue'

/** Add agents or tools to an environment that is there. It closes as they start to install: their rows show the rest. */
const props = defineProps<{ open: boolean; at: EnvAt }>()
const emit = defineEmits<{ close: []; unity: [] }>()

const { t } = useI18n()
const envs = useEnvironments()
const jobs = useEnvJobs()
const picked = ref<Set<EnvComponentId>>(new Set())
const versions = ref<EnvVersions>({})
watch(() => props.open, (o) => { if (o) { picked.value = new Set(); versions.value = {} } })

const installed = computed(() => toolRows(props.at).filter(r => r.component).map(r => r.id))
const adding = computed(() => effectiveComponents(picked.value).filter(id => id !== 'base' && !installed.value.includes(id)))
const busy = computed(() => !!jobs.running(placeOf(props.at), 'setup'))
/** What came along with a tick, said once. */
const note = computed(() => {
  if (busy.value) return t('envs.kit.busy')
  const extra = adding.value.find(id => !picked.value.has(id))
  const by = extra && [...picked.value].find(id => effectiveComponents([id]).includes(extra))
  return extra && by ? t('envs.kit.needs', { name: envComponentName(by), other: envComponentName(extra) }) : ''
})
function submit() {
  if (!adding.value.length || busy.value) return
  emit('close')
  // Unity asks which editor, a machine's Lore server where it listens: alone, their own dialog comes instead.
  if (adding.value.length === 1 && adding.value[0] === 'unity') return emit('unity')
  void installTools(props.at, adding.value, { versions: Object.fromEntries(Object.entries(versions.value).filter(([id]) => adding.value.includes(id as EnvComponentId))) })
  if (adding.value.length > 1 && adding.value.includes('lore-server') && envs.host(props.at.hostId)?.machine) envs.dialog = { kind: 'machine-lore', hostId: props.at.hostId }
}
</script>

<template>
  <UiDialog :open="open" :title="t('envs.kit.addTo', { name: envLabels(at.hostId, at.instance).label })" :width="560" @close="emit('close')">
    <EnvToolPicker v-model:picked="picked" v-model:versions="versions" :installed="installed" :machine="!!envs.host(at.hostId)?.machine" />
    <template v-if="note" #note>{{ note }}</template>
    <template #footer>
      <UiButton variant="ghost" @click="emit('close')">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" :disabled="!adding.length || busy" @click="submit">{{ adding.length ? t('envs.kit.install', adding.length) : t('common.actions.install') }}</UiButton>
    </template>
  </UiDialog>
</template>
