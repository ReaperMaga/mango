<script setup lang="ts">
import { Check, FilePen, Info, Map as MapIcon, Minus, Play, Plus, ShieldCheck, Zap } from 'lucide-vue-next'
import type { Component } from 'vue'
import type { PermissionMode } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { MAX_PARALLEL, MAX_REVIEW_ROUNDS } from '~/utils/orchestration'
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

const MODES: { value: PermissionMode; icon: Component }[] = [
  { value: 'plan', icon: MapIcon }, { value: 'ask', icon: ShieldCheck }, { value: 'edits', icon: FilePen }, { value: 'auto', icon: Zap },
]
const modeOptions = computed(() => MODES.map(m => ({ value: m.value, label: t(`general.modes.${m.value}.label`), icon: m.icon, title: t(`general.modes.${m.value}.hint`) })))

const settings = computed(() => props.run.settings)
const setRounds = (n: number) => orch.update(props.run.id, { settings: { reviewRounds: n } })
const setParallel = (n: number) => orch.update(props.run.id, { settings: { parallel: n } })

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
      <UiField :label="t('orchestrator.setup.mode')">
        <!-- One choice per line (icon, name), as the run menu lists the modes: four never fit a row of this column. -->
        <div class="setup__modes" role="radiogroup" :aria-label="t('orchestrator.setup.mode')">
          <label v-for="m in modeOptions" :key="m.value" class="setup__mode" :class="{ 'is-on': settings.mode === m.value }" :title="m.title">
            <input
              class="setup__mode-input"
              type="radio"
              name="orc-mode"
              :value="m.value"
              :checked="settings.mode === m.value"
              @change="orch.update(run.id, { settings: { mode: m.value } })"
            >
            <component :is="m.icon" class="setup__mode-icon" aria-hidden="true" />
            <span class="setup__mode-label">{{ m.label }}</span>
            <Check v-if="settings.mode === m.value" class="setup__mode-check" aria-hidden="true" />
          </label>
        </div>
      </UiField>
      <p v-if="settings.mode === 'ask'" class="setup__note" role="note"><Info aria-hidden="true" />{{ t('orchestrator.setup.askNote') }}</p>
      <p v-else class="setup__mode-hint">{{ t(`general.modes.${settings.mode}.hint`) }}</p>

      <div class="setup__line">
        <div class="setup__line-text">
          <span id="orc-rounds" class="setup__label">{{ t('orchestrator.setup.rounds') }}</span>
          <span class="setup__hint">{{ t('orchestrator.setup.roundsHint') }}</span>
        </div>
        <div class="setup__step" role="group" aria-labelledby="orc-rounds">
          <UiIconButton size="sm" :label="t('orchestrator.setup.fewer')" :disabled="settings.reviewRounds <= 0" @click="setRounds(settings.reviewRounds - 1)"><Minus /></UiIconButton>
          <span class="setup__n tabular" aria-live="polite">{{ settings.reviewRounds }}</span>
          <UiIconButton size="sm" :label="t('orchestrator.setup.more')" :disabled="settings.reviewRounds >= MAX_REVIEW_ROUNDS" @click="setRounds(settings.reviewRounds + 1)"><Plus /></UiIconButton>
        </div>
      </div>
      <div class="setup__line">
        <div class="setup__line-text">
          <span id="orc-parallel" class="setup__label">{{ t('orchestrator.setup.parallel') }}</span>
          <span class="setup__hint">{{ t('orchestrator.setup.parallelHint') }}</span>
        </div>
        <div class="setup__step" role="group" aria-labelledby="orc-parallel">
          <UiIconButton size="sm" :label="t('orchestrator.setup.fewer')" :disabled="settings.parallel <= 1" @click="setParallel(settings.parallel - 1)"><Minus /></UiIconButton>
          <span class="setup__n tabular" aria-live="polite">{{ settings.parallel }}</span>
          <UiIconButton size="sm" :label="t('orchestrator.setup.more')" :disabled="settings.parallel >= MAX_PARALLEL" @click="setParallel(settings.parallel + 1)"><Plus /></UiIconButton>
        </div>
      </div>
      <div class="setup__line">
        <div class="setup__line-text">
          <span id="orc-commit" class="setup__label">{{ t('orchestrator.setup.commit') }}</span>
          <span class="setup__hint">{{ t('orchestrator.setup.commitHint') }}</span>
        </div>
        <SettingsSwitch :model-value="settings.commit" labelledby="orc-commit" @update:model-value="(v: boolean) => orch.update(run.id, { settings: { commit: v } })" />
      </div>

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
.setup__mode-hint { margin: -4px 0 0; font-size: var(--text-xs); color: var(--fg-subtle); }
.setup__note { display: flex; gap: var(--space-2); margin: -4px 0 0; font-size: var(--text-xs); color: var(--ripe-waiting-fg); }
.setup__note svg { width: 14px; height: 14px; flex: none; margin-top: 1px; }
/* The modes: rows like a menu's, the chosen one on the active wash with a check in accent ink. */
.setup__modes { display: grid; gap: 1px; }
.setup__mode {
  position: relative;
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) 14px;
  align-items: center;
  gap: var(--space-2);
  height: 28px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  color: var(--fg-muted);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.setup__mode:hover { background: var(--bg-hover); color: var(--fg); }
.setup__mode.is-on { background: var(--bg-active); color: var(--fg); font-weight: 540; }
.setup__mode-input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.setup__mode:has(.setup__mode-input:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.setup__mode-icon { width: 14px; height: 14px; stroke-width: 1.75; color: var(--fg-subtle); }
.setup__mode.is-on .setup__mode-icon { color: var(--fg); }
.setup__mode-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.setup__mode-check { width: 14px; height: 14px; stroke-width: 2; color: var(--accent-ink); }
.setup__line { display: flex; align-items: center; gap: var(--space-3); padding-top: var(--space-3); border-top: 1px solid var(--line-soft); }
.setup__line-text { flex: 1; min-width: 0; display: grid; gap: 2px; }
.setup__label { font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
.setup__hint { font-size: var(--text-xs); color: var(--fg-subtle); }
.setup__step { display: inline-flex; align-items: center; gap: 2px; }
.setup__n { min-width: 2ch; text-align: center; font-size: var(--text-md); font-weight: 560; color: var(--fg); }
.setup__start { display: grid; gap: var(--space-2); padding-top: var(--space-4); border-top: 1px solid var(--line-soft); }
.setup__problems { font-size: var(--text-xs); color: var(--ripe-error-fg); }
.setup__problems-head { margin: 0 0 2px; font-weight: 560; }
.setup__problems ul { margin: 0; padding-left: 16px; display: grid; gap: 2px; }

@container orc (max-width: 820px) {
  .setup { grid-template-columns: minmax(0, 1fr); gap: var(--space-6); }
  .setup__side { position: static; }
}
</style>
