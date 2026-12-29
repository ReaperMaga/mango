<script setup lang="ts">
import type { MenuItem } from '~/types/ui'
import type { SliceRun } from '~/types/slices'
import type { NextStep } from '~/slices/view'
import { useThreads } from '~/stores/threads'

/** The foot of an earlier run: nothing is written to it, so one line says what it is, with the way back. */
const props = defineProps<{ run: SliceRun; next: NextStep }>()
const emit = defineEmits<{ back: []; history: [] }>()
const threads = useThreads()
const { t } = useI18n()
const { page, pull } = useSliceActs(() => props.run)
const pulling = ref(false)
async function make() {
  if (pulling.value) return
  pulling.value = true
  await pull()
  pulling.value = false
}
const menu = computed<MenuItem[]>(() => [
  ...(props.next === 'pull' ? [{ label: t('slices.pull'), disabled: pulling.value, onSelect: () => { void make() } }] : []),
  { label: t(page.value.goal ? 'slices.goalHide' : 'slices.goal'), onSelect: () => { page.value.goal = !page.value.goal } },
  ...(threads.byId(props.run.chats.plan ?? '') ? [{ label: t('slices.plannerChat'), onSelect: () => threads.show(props.run.chats.plan!) }] : []),
  { label: t('slices.earlier'), onSelect: () => emit('history') },
])
</script>

<template>
  <div class="m-strip ea">
    <div class="m-grow">
      <p>{{ t('orchestrator.history.viewing') }}</p>
      <p v-if="page.error" class="m-small is-fail" role="alert">{{ page.error }}</p>
    </div>
    <OrchestratorMore :items="menu" :label="t('slices.more')" />
    <UiButton size="sm" @click="emit('back')">{{ t('orchestrator.history.back') }}</UiButton>
  </div>
</template>

<style scoped>
.ea p { margin: 0; overflow-wrap: anywhere; }
</style>
