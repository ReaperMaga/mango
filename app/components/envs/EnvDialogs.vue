<script setup lang="ts">
import { type EnvAt, installTools, placeOf } from '~/composables/envActions'
import type { EnvDialogKind } from '~/composables/envMenu'
import { instanceKey, useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import type { EnvUnityEditor } from '~/types/ipc'
import EnvDeleteDialog from './EnvDeleteDialog.vue'
import EnvRenameDialog from './EnvRenameDialog.vue'
import EnvResizeDialog from './EnvResizeDialog.vue'
import EnvShareDialog from './EnvShareDialog.vue'
import EnvToolsDialog from './EnvToolsDialog.vue'
import EnvUnityDialog from './EnvUnityDialog.vue'

/** The dialogs about one environment, for its page and for the tool window beside a chat: `show(kind)` opens one. */
const props = defineProps<{ at: EnvAt }>()

const envs = useEnvironments()
const jobs = useEnvJobs()
const kind = ref<EnvDialogKind | null>(null)
defineExpose({ show: (k: EnvDialogKind) => { kind.value = k } })

const key = computed(() => placeOf(props.at))
const inst = computed(() => envs.instance(props.at.hostId, props.at.instance))
/** Remembered, so the delete dialog can still name it once it is gone from the list. */
const vm = ref(false)
watch(inst, (i) => { if (i) vm.value = i.kind === 'vm' }, { immediate: true })
const unity = computed(() => envs.components[key.value]?.find(c => c.id === 'unity') ?? null)
const single = computed(() => { const h = envs.host(props.at.hostId); return !!h?.direct || !!h?.machine })

function onUnity(editor: EnvUnityEditor | null) {
  kind.value = null
  void installTools(props.at, ['unity'], { unity: editor })
}
function onRenamed(name: string, note: string | null) {
  kind.value = null
  jobs.drop(key.value)
  const to = instanceKey(props.at.hostId, name)
  if (note) envs.notes[to] = note
  else delete envs.notes[to]
  // Its page is keyed by name: show the renamed one, unless the user went elsewhere meanwhile.
  const sel = envs.selected
  if (sel?.hostId === props.at.hostId && sel.instance === props.at.instance) envs.select(props.at.hostId, name)
}
function onResized(note: string | null) {
  kind.value = null
  if (note) envs.notes[key.value] = note
  else delete envs.notes[key.value]
}
function onDeleted() {
  kind.value = null
  jobs.drop(key.value)
  const sel = envs.selected
  if (sel?.hostId === props.at.hostId && sel.instance === props.at.instance) envs.select(props.at.hostId)
}
</script>

<template>
  <EnvToolsDialog :open="kind === 'tools'" :at="at" @close="kind = null" @unity="kind = 'unity'" />
  <EnvUnityDialog :open="kind === 'unity'" :host-id="at.hostId" :instance="at.instance" :hub-installed="!!unity?.installed" :editors="unity?.editors ?? []" @close="kind = null" @install="onUnity" />
  <EnvShareDialog :open="kind === 'share'" :host-id="at.hostId" :instance="at.instance" @close="kind = null" />
  <template v-if="!single">
    <EnvRenameDialog :open="kind === 'rename'" :host-id="at.hostId" :name="at.instance" :running="inst?.status === 'running'" @close="kind = null" @renamed="onRenamed" />
    <EnvResizeDialog v-if="inst" :open="kind === 'resize'" :host-id="at.hostId" :instance="inst" @close="kind = null" @resized="onResized" />
    <!-- Not gated on `inst`: the list refreshes (and drops it) before the dialog reports back. -->
    <EnvDeleteDialog :open="kind === 'delete'" :host-id="at.hostId" :name="at.instance" :kind="vm ? 'vm' : 'container'" @close="kind = null" @deleted="onDeleted" />
  </template>
</template>
