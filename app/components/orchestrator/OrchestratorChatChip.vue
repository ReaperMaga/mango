<script setup lang="ts">
import { ChevronLeft } from 'lucide-vue-next'
import type { Thread } from '~/types/chat'
import { titleOf } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { sliceChat } from '~/composables/projectRun'
import { openOrchestrator, useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * Whose chat this is, in the pane's tab strip, and the way back to its run: the slice and the part ("Save a card ·
 * builder"), or a team chat's persona and role. Nothing for an ordinary chat, or one whose run is gone.
 */
const props = defineProps<{ thread: Thread }>()

const orch = useOrchestrator()
const { t, personaName, roleText } = useOrchestratorWords()

const chip = computed(() => {
  const slice = sliceChat(props.thread.id)
  if (slice) return { label: slice.label, title: [slice.label, t('slices.shell.back', { title: slice.title }), slice.folder].filter(Boolean).join('\n'), open: slice.open }
  const of = orch.runOfChat(props.thread.id)
  if (!of) return null
  const name = personaName(of.persona)
  const role = roleText(of.persona.role)
  return {
    /** "Security, Reviewer"; a persona named after its role ("Lead") once. */
    label: name.toLocaleLowerCase() === role.toLocaleLowerCase() ? name : t('orchestrator.chat.whose', { name, role }),
    title: t('orchestrator.chat.whoseTitle', { name, role, run: titleOf(of.run) || t('orchestrator.name') }),
    open: () => openOrchestrator(of.run.projectPath),
  }
})
</script>

<template>
  <UiButton v-if="chip" variant="ghost" size="sm" :title="chip.title" @click="chip.open()"><ChevronLeft aria-hidden="true" /><span class="tchip m-cut">{{ chip.label }}</span></UiButton>
</template>

<style scoped>
.tchip { max-width: 200px; }
</style>
