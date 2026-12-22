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
  showDecisionInbox(null)
  if (workspace.activeProjectPath !== run.projectPath) workspace.setActiveProject(run.projectPath)
  threads.show(id)
}
const pending = computed(() => orch.runs.filter(run => !run.archived)
  .map(run => ({ run, items: run.decisions?.filter(d => d.status === 'pending') ?? [], prompts: teamPrompts(run) }))
  .filter(({ items, prompts }) => items.length || prompts.length))
const count = computed(() => pending.value.reduce((sum, group) => sum + group.items.length + group.prompts.length, 0))
const groups = computed(() => pending.value.filter(({ run }) => decisionInbox.value === '*' || run.id === decisionInbox.value))
const inbox = ref<HTMLElement>()
// UiDialog focuses the first input on nextTick. Queue the requested focus after its watcher.
watch([decisionInbox, inboxQuestion], async ([run, id]) => {
  if (!run || !id) return
  await nextTick()
  if (decisionInbox.value !== run || inboxQuestion.value !== id) return
  const card = inbox.value?.querySelector<HTMLElement>('[data-question="' + CSS.escape(id) + '"]')
  if (!card) {
    // A sync may have removed the question while opening. Don't leave another answer focused.
    inbox.value?.focus()
    return
  }
  const control = card.querySelector<HTMLElement>('textarea:enabled') ?? card
  control.focus({ preventScroll: true })
  card.scrollIntoView({ block: 'center' })
  control.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })

function jump(run: Orchestration, d: Decision) {
  showDecisionInbox(null)
  decisionTarget.value = { run: run.id, phase: d.phase, view: d.kind === 'plan' ? 'plan' : 'results' }
  openOrchestrator(run.projectPath)
}
</script>

<template>
  <button v-if="count" type="button" class="inbox" :title="t('runUI.needs')" :aria-label="t('runUI.needs') + ' ' + count" @click="showDecisionInbox('*')">
    <Inbox aria-hidden="true" /> {{ count }}
  </button>
  <UiDialog :open="!!decisionInbox" :title="t('runUI.needs')" :width="660" @close="showDecisionInbox(null)">
    <div ref="inbox" class="run-stack" tabindex="-1">
      <UiButton v-if="decisionInbox !== '*' && groups.length < pending.length" size="sm" @click="showDecisionInbox('*')">{{ t('runUI.all') }} · {{ count }}</UiButton>
      <p v-if="!groups.length" role="status">{{ t('runUI.emptyInbox') }}</p>
      <section v-for="{ run, items, prompts } in groups" :key="run.id" class="run-stack">
        <h3 class="run-title" :title="run.projectPath">{{ baseName(run.projectPath) }} · {{ titleOf(run) }}</h3>
        <div v-for="prompt in prompts" :key="prompt.id" class="run-row run-section">
          <span class="run-grow">{{ personaName(prompt.person) }}</span>
          <UiButton size="sm" @click="openPrompt(run, prompt.id)">{{ t(prompt.kind === 'approval' ? 'runUI.openPermission' : 'runUI.openQuestion') }}</UiButton>
        </div>
        <OrchestratorDecision v-for="d in items" :key="d.id + ':' + d.revision" :data-question="d.id" tabindex="-1" :run="run" :decision="d" @jump="jump(run, d)" />
      </section>
    </div>
  </UiDialog>
</template>

<style scoped>
.inbox { display: flex; align-items: center; gap: var(--space-1); height: 26px; padding: 0 var(--space-2); border-radius: var(--radius-sm); color: var(--ripe-waiting-fg); font-size: var(--text-xs); }
.inbox svg { width: 15px; height: 15px; }
.inbox:hover { background: var(--bg-hover); }
</style>
