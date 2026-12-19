<script setup lang="ts">
import { Network } from 'lucide-vue-next'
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
  <button
    v-if="of"
    type="button"
    class="tchip"
    :title="t('orchestrator.chat.whoseTitle', { name: personaName(of.persona), role: roleText(of.persona.role), run: titleOf(of.run) || t('orchestrator.name') })"
    @click="openOrchestrator(of.run.projectPath)"
  >
    <Network aria-hidden="true" />
    <span class="tchip__text">{{ label }}</span>
  </button>
</template>

<style scoped>
.tchip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 220px;
  height: 22px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 540;
  color: var(--fg-subtle);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.tchip:hover { background: var(--bg-hover); color: var(--fg); }
.tchip:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -1px; }
.tchip svg { width: 13px; height: 13px; flex: none; stroke-width: 1.85; color: var(--accent-ink); }
.tchip__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
