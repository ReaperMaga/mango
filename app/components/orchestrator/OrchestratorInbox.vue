<script setup lang="ts">
import { Inbox } from 'lucide-vue-next'
import type { Decision, Orchestration } from '~/types/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { titleOf } from '~/utils/orchestration'
import { baseName } from '~/utils/paths'
import { openOrchestrator, useOrchestratorWords } from '~/composables/orchestratorWords'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'

const orch = useOrchestrator()
const { t, personaName } = useOrchestratorWords()
const workspace = useWorkspace()
const threads = useThreads()
function openPrompt(run: Orchestration, id: string) {
  if (!teamPrompts(run).some(p => p.id === id)) return
  decisionInbox.value = null
  if (workspace.activeProjectPath !== run.projectPath) workspace.setActiveProject(run.projectPath)
  threads.show(id)
}
const pending = computed(() => orch.runs.filter(run => !run.archived)
  .map(run => ({ run, items: run.decisions?.filter(d => d.status === 'pending') ?? [], prompts: teamPrompts(run) }))
  .filter(({ items, prompts }) => items.length || prompts.length))
const count = computed(() => pending.value.reduce((sum, group) => sum + group.items.length + group.prompts.length, 0))
const groups = computed(() => pending.value.filter(({ run }) => decisionInbox.value === '*' || run.id === decisionInbox.value))
function jump(run: Orchestration, d: Decision) {
  decisionInbox.value = null
  decisionTarget.value = { run: run.id, phase: d.phase, view: d.kind === 'plan' ? 'plan' : 'results' }
  openOrchestrator(run.projectPath)
}
</script>

<template>
  <button v-if="count" type="button" class="inbox" :title="t('runUI.needs')" :aria-label="t('runUI.needs') + ' ' + count" @click="showDecisionInbox('*')">
    <Inbox aria-hidden="true" /> {{ count }}
  </button>
  <UiDialog :open="!!decisionInbox" :title="t('runUI.needs')" :width="660" @close="showDecisionInbox(null)">
    <div class="run-stack">
      <UiButton v-if="decisionInbox !== '*' && groups.length < pending.length" size="sm" @click="showDecisionInbox('*')">{{ t('runUI.all') }} · {{ count }}</UiButton>
      <p v-if="!groups.length" role="status">{{ t('runUI.emptyInbox') }}</p>
      <section v-for="{ run, items, prompts } in groups" :key="run.id" class="run-stack">
        <h3 class="run-title" :title="run.projectPath">{{ baseName(run.projectPath) }} · {{ titleOf(run) }}</h3>
        <div v-for="prompt in prompts" :key="prompt.id" class="run-row run-section">
          <span class="run-grow">{{ personaName(prompt.person) }}</span>
          <UiButton size="sm" @click="openPrompt(run, prompt.id)">{{ t(prompt.kind === 'approval' ? 'runUI.openPermission' : 'runUI.openQuestion') }}</UiButton>
        </div>
        <OrchestratorDecision v-for="d in items" :key="d.id + ':' + d.revision" :run="run" :decision="d" @jump="jump(run, d)" />
      </section>
    </div>
  </UiDialog>
</template>

<style scoped>
.inbox { display: flex; align-items: center; gap: var(--space-1); height: 26px; padding: 0 var(--space-2); border-radius: var(--radius-sm); color: var(--ripe-waiting-fg); font-size: var(--text-xs); }
.inbox svg { width: 15px; height: 15px; }
.inbox:hover { background: var(--bg-hover); }
</style>
