<script setup lang="ts">
import { Info, Minus, Plus } from 'lucide-vue-next'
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

const MODES: PermissionMode[] = ['plan', 'ask', 'edits', 'auto']

const settings = computed(() => props.run.settings)
const setRounds = (n: number) => orch.update(props.run.id, { settings: { reviewRounds: n } })
const setParallel = (n: number) => orch.update(props.run.id, { settings: { parallel: n } })
</script>

<template>
  <div class="set">
    <UiField :for="`${id}-mode`" :label="t('orchestrator.setup.mode')">
      <select
        :id="`${id}-mode`"
        class="input"
        :value="settings.mode"
        @change="orch.update(run.id, { settings: { mode: ($event.target as HTMLSelectElement).value as PermissionMode } })"
      >
        <option v-for="mode in MODES" :key="mode" :value="mode">{{ t(`general.modes.${mode}.label`) }}</option>
      </select>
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
.set__line { display: flex; align-items: center; gap: var(--space-3); padding-top: var(--space-3); border-top: 1px solid var(--line-soft); }
.set__line-text { flex: 1; min-width: 0; display: grid; gap: 2px; }
.set__label { font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
.set__hint { font-size: var(--text-xs); color: var(--fg-subtle); }
.set__step { display: inline-flex; align-items: center; gap: 2px; }
.set__n { min-width: 2ch; text-align: center; font-size: var(--text-md); font-weight: 560; color: var(--fg); }
</style>
