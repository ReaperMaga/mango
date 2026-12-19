<script setup lang="ts">
import { Play } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A draft: the goal, the team and how it runs, then Start. What stops a start is said where it belongs
 * (a persona's in its row) and listed beside Start.
 */
const props = defineProps<{ run: Orchestration }>()

const orch = useOrchestrator()
const { t, personaName } = useOrchestratorWords()

const problems = computed(() => orch.problemsOf(props.run.id))
const listed = computed(() => problems.value.map((p) => {
  const text = t(`orchestrator.problems.${p.code}`)
  const persona = p.persona ? props.run.personas.find(x => x.id === p.persona) : undefined
  return { key: `${p.code}:${p.persona ?? ''}`, text: persona ? t('orchestrator.problems.persona', { name: personaName(persona), problem: text }) : text }
}))
const goalMissing = computed(() => problems.value.some(p => p.code === 'no-goal'))
/** The goal's own error shows once the field was left empty, not on a fresh draft. */
const showProblems = ref(false)

const generating = ref(false)
const starting = ref(false)
async function start() {
  if (problems.value.length || starting.value) return
  starting.value = true
  try { await orch.start(props.run.id) } finally { starting.value = false }
}
</script>

<template>
  <div class="setup">
    <div class="setup__main">
      <section class="setup__goal">
        <UiField :label="t('orchestrator.setup.goal')" :hint="t('orchestrator.setup.goalHint')" :error="showProblems && goalMissing ? t('orchestrator.problems.no-goal') : null" for="orc-goal">
          <textarea
            id="orc-goal"
            class="setup__goal-field"
            :value="run.goal"
            rows="6"
            :placeholder="t('orchestrator.setup.goalPlaceholder')"
            @input="orch.update(run.id, { goal: ($event.target as HTMLTextAreaElement).value })"
            @blur="showProblems = true"
          />
        </UiField>
      </section>
      <OrchestratorTeam :run="run" :problems="problems" @generate="generating = true" />
    </div>

    <aside class="setup__side">
      <h3 class="setup__head">{{ t('orchestrator.setup.settings') }}</h3>
      <OrchestratorSettings :run="run" />

      <div class="setup__start">
        <UiButton variant="primary" block :loading="starting" :disabled="problems.length > 0" @click="start"><Play /> {{ t('orchestrator.setup.start') }}</UiButton>
        <div v-if="listed.length" class="setup__problems">
          <p class="setup__problems-head">{{ t('orchestrator.setup.toFix') }}</p>
          <ul role="list">
            <li v-for="p in listed" :key="p.key">{{ p.text }}</li>
          </ul>
        </div>
        <p v-else class="setup__hint">{{ t('orchestrator.setup.ready') }}</p>
      </div>
    </aside>

    <OrchestratorGenerateDialog :open="generating" :run="run" @close="generating = false" />
  </div>
</template>

<style scoped>
/* Two columns where there is room: the goal and team, then the settings and Start; one column below that. */
.setup { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: var(--space-8); align-items: start; }
.setup__main { display: grid; gap: var(--space-6); min-width: 0; }
.setup__goal-field {
  width: 100%;
  min-height: 132px;
  padding: var(--space-3);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  color: var(--fg);
  font: inherit;
  font-size: var(--text-md);
  line-height: var(--leading-chat);
  resize: vertical;
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.setup__goal-field::placeholder { color: var(--fg-faint); }
.setup__goal-field:focus { outline: none; border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
:deep(.field.has-error) .setup__goal-field { border-color: color-mix(in oklch, var(--ripe-error) 60%, transparent); }

.setup__side { position: sticky; top: 0; display: grid; gap: var(--space-3); min-width: 0; }
.setup__side :deep(.field + .field) { margin-top: 0; }
.setup__head { margin: 0; font-size: var(--text-md); font-weight: 620; color: var(--fg); min-height: 28px; display: flex; align-items: center; }
.setup__hint { font-size: var(--text-xs); color: var(--fg-subtle); }
.setup__start { display: grid; gap: var(--space-2); padding-top: var(--space-4); border-top: 1px solid var(--line-soft); }
.setup__problems { font-size: var(--text-xs); color: var(--ripe-error-fg); }
.setup__problems-head { margin: 0 0 2px; font-weight: 560; }
.setup__problems ul { margin: 0; padding-left: 16px; display: grid; gap: 2px; }

@container orc (max-width: 820px) {
  .setup { grid-template-columns: minmax(0, 1fr); gap: var(--space-6); }
  .setup__side { position: static; }
}
</style>
