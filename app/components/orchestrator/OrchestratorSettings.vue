<script setup lang="ts">
import { Check, FilePen, Info, Map as MapIcon, Minus, Plus, ShieldCheck, Zap } from 'lucide-vue-next'
import type { Component } from 'vue'
import type { PermissionMode } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { MAX_PARALLEL, MAX_REVIEW_ROUNDS } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { isEnvPath } from '~/utils/envPath'

/**
 * How a run runs: the permission mode, review rounds, workers at once, commit, a new conversation each phase, where it
 * runs (a remote project) and planning on GitHub. The same in a draft's setup and on a paused or failed run's overview
 * (the store allows these there); planning on GitHub is chosen in the draft and only shown afterwards.
 */
const props = defineProps<{ run: Orchestration }>()

const orch = useOrchestrator()
const { t } = useI18n()
const id = useId()

const MODES: { value: PermissionMode; icon: Component }[] = [
  { value: 'plan', icon: MapIcon }, { value: 'ask', icon: ShieldCheck }, { value: 'edits', icon: FilePen }, { value: 'auto', icon: Zap },
]
const modeOptions = computed(() => MODES.map(m => ({ value: m.value, label: t(`general.modes.${m.value}.label`), icon: m.icon, title: t(`general.modes.${m.value}.hint`) })))

const settings = computed(() => props.run.settings)
const setRounds = (n: number) => orch.update(props.run.id, { settings: { reviewRounds: n } })
const setParallel = (n: number) => orch.update(props.run.id, { settings: { parallel: n } })
</script>

<template>
  <div class="set">
    <UiField :label="t('orchestrator.setup.mode')">
      <!-- One choice per line (icon, name), as the run menu lists the modes: four never fit a row of this column. -->
      <div class="set__modes" role="radiogroup" :aria-label="t('orchestrator.setup.mode')">
        <label v-for="m in modeOptions" :key="m.value" class="set__mode" :class="{ 'is-on': settings.mode === m.value }" :title="m.title">
          <input
            class="set__mode-input"
            type="radio"
            :name="`${id}-mode`"
            :value="m.value"
            :checked="settings.mode === m.value"
            @change="orch.update(run.id, { settings: { mode: m.value } })"
          >
          <component :is="m.icon" class="set__mode-icon" aria-hidden="true" />
          <span class="set__mode-label">{{ m.label }}</span>
          <Check v-if="settings.mode === m.value" class="set__mode-check" aria-hidden="true" />
        </label>
      </div>
    </UiField>
    <p v-if="settings.mode === 'ask'" class="set__note" role="note"><Info aria-hidden="true" />{{ t('orchestrator.setup.askNote') }}</p>
    <p v-else class="set__mode-hint">{{ t(`general.modes.${settings.mode}.hint`) }}</p>

    <div class="set__line">
      <div class="set__line-text">
        <span :id="`${id}-rounds`" class="set__label">{{ t('orchestrator.setup.rounds') }}</span>
        <span class="set__hint">{{ t('orchestrator.setup.roundsHint') }}</span>
      </div>
      <div class="set__step" role="group" :aria-labelledby="`${id}-rounds`">
        <UiIconButton size="sm" :label="t('orchestrator.setup.fewer')" :disabled="settings.reviewRounds <= 0" @click="setRounds(settings.reviewRounds - 1)"><Minus /></UiIconButton>
        <span class="set__n tabular" aria-live="polite">{{ settings.reviewRounds }}</span>
        <UiIconButton size="sm" :label="t('orchestrator.setup.more')" :disabled="settings.reviewRounds >= MAX_REVIEW_ROUNDS" @click="setRounds(settings.reviewRounds + 1)"><Plus /></UiIconButton>
      </div>
    </div>
    <div v-if="settings.reviewRounds && run.personas.some(p => p.role === 'reviewer' && p.agent === 'codex')" class="set__line">
      <div class="set__line-text">
        <span :id="`${id}-blocked`" class="set__label">{{ t('orchestrator.setup.continueBlocked') }}</span>
        <span class="set__hint">{{ t('orchestrator.setup.continueBlockedHint') }}</span>
      </div>
      <SettingsSwitch :model-value="!!settings.continueBlockedReviews" :labelledby="`${id}-blocked`" @update:model-value="(v: boolean) => orch.update(run.id, { settings: { continueBlockedReviews: v } })" />
    </div>
    <div class="set__line">
      <div class="set__line-text">
        <span :id="`${id}-parallel`" class="set__label">{{ t('orchestrator.setup.parallel') }}</span>
        <span class="set__hint">{{ t('orchestrator.setup.parallelHint') }}</span>
      </div>
      <div class="set__step" role="group" :aria-labelledby="`${id}-parallel`">
        <UiIconButton size="sm" :label="t('orchestrator.setup.fewer')" :disabled="settings.parallel <= 1" @click="setParallel(settings.parallel - 1)"><Minus /></UiIconButton>
        <span class="set__n tabular" aria-live="polite">{{ settings.parallel }}</span>
        <UiIconButton size="sm" :label="t('orchestrator.setup.more')" :disabled="settings.parallel >= MAX_PARALLEL" @click="setParallel(settings.parallel + 1)"><Plus /></UiIconButton>
      </div>
    </div>
    <div class="set__line">
      <div class="set__line-text">
        <span :id="`${id}-commit`" class="set__label">{{ t('orchestrator.setup.commit') }}</span>
        <span class="set__hint">{{ t('orchestrator.setup.commitHint') }}</span>
      </div>
      <SettingsSwitch :model-value="settings.commit" :labelledby="`${id}-commit`" @update:model-value="(v: boolean) => orch.update(run.id, { settings: { commit: v } })" />
    </div>
    <div class="set__line">
      <div class="set__line-text">
        <span :id="`${id}-fresh`" class="set__label">{{ t('orchestrator.setup.fresh') }}</span>
        <span class="set__hint">{{ t('orchestrator.setup.freshHint') }}</span>
      </div>
      <SettingsSwitch :model-value="settings.freshPhases !== false" :labelledby="`${id}-fresh`" @update:model-value="(v: boolean) => orch.update(run.id, { settings: { freshPhases: v } })" />
    </div>
    <!-- How the run is kept beside the record: chosen here, fixed once it starts (the overview shows it read-only). -->
    <!-- A remote project's run: from this computer, or driven by a coordinator in the environment. -->
    <OrchestratorWhere v-if="isEnvPath(run.projectPath)" :run="run" />
    <OrchestratorTracker :run="run" />
    <div v-if="run.tracker && settings.commit" class="set__line">
      <div class="set__line-text">
        <span :id="`${id}-push`" class="set__label">{{ t('orchestrator.setup.push') }}</span>
        <span class="set__hint">{{ t('orchestrator.setup.pushHint') }}</span>
      </div>
      <SettingsSwitch :model-value="!!run.tracker.push" :labelledby="`${id}-push`" @update:model-value="(v: boolean) => orch.setPush(run.id, v)" />
    </div>
  </div>
</template>

<style scoped>
.set { display: grid; gap: var(--space-3); min-width: 0; }
.set :deep(.field + .field) { margin-top: 0; }
.set__mode-hint { margin: -4px 0 0; font-size: var(--text-xs); color: var(--fg-subtle); }
.set__note { display: flex; gap: var(--space-2); margin: -4px 0 0; font-size: var(--text-xs); color: var(--fg-muted); }
/* Advice, not a failure: secondary text with the info mark; red is kept for what stops a start. */
.set__note svg { width: 14px; height: 14px; flex: none; margin-top: 1px; color: var(--fg-subtle); }
/* The modes: rows like a menu's, the chosen one on the active wash with a check in accent ink. */
.set__modes { display: grid; gap: 1px; }
.set__mode {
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
.set__mode:hover { background: var(--bg-hover); color: var(--fg); }
.set__mode.is-on { background: var(--bg-active); color: var(--fg); font-weight: 540; }
.set__mode-input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.set__mode:has(.set__mode-input:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.set__mode-icon { width: 14px; height: 14px; stroke-width: 1.75; color: var(--fg-subtle); }
.set__mode.is-on .set__mode-icon { color: var(--fg); }
.set__mode-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.set__mode-check { width: 14px; height: 14px; stroke-width: 2; color: var(--accent-ink); }
.set__line { display: flex; align-items: center; gap: var(--space-3); padding-top: var(--space-3); border-top: 1px solid var(--line-soft); }
.set__line-text { flex: 1; min-width: 0; display: grid; gap: 2px; }
.set__label { font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
.set__hint { font-size: var(--text-xs); color: var(--fg-subtle); }
.set__step { display: inline-flex; align-items: center; gap: 2px; }
.set__n { min-width: 2ch; text-align: center; font-size: var(--text-md); font-weight: 560; color: var(--fg); }
</style>
