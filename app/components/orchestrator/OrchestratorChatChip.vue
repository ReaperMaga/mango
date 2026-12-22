<script setup lang="ts">
import { ChevronLeft } from 'lucide-vue-next'
import type { Thread } from '~/types/chat'
import { titleOf } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { openOrchestrator, useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * Whose chat this is, in the pane's tab strip: a team chat names its persona and role, and opens the
 * Orchestrator. Nothing for an ordinary chat, or one whose run is gone.
 */
const props = defineProps<{ thread: Thread }>()

const orch = useOrchestrator()
const { t, personaName, roleText } = useOrchestratorWords()
const of = computed(() => orch.runOfChat(props.thread.id))
/** "Security, Reviewer"; a persona named after its role ("Lead") once. */
const label = computed(() => {
  if (!of.value) return ''
  const name = personaName(of.value.persona)
  const role = roleText(of.value.persona.role)
  return name.toLocaleLowerCase() === role.toLocaleLowerCase() ? name : t('orchestrator.chat.whose', { name, role })
})
</script>

<template>
  <UiButton v-if="of" variant="ghost" size="sm" :title="t('orchestrator.chat.whoseTitle', { name: personaName(of.persona), role: roleText(of.persona.role), run: titleOf(of.run) || t('orchestrator.name') })" @click="openOrchestrator(of.run.projectPath)"><ChevronLeft aria-hidden="true" /><span class="tchip m-cut">{{ label }}</span></UiButton>
</template>

<style scoped>
.tchip { max-width: 200px; }
</style>
