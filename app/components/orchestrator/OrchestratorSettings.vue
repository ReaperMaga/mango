<script setup lang="ts">
import { Laptop, Minus, Plus } from 'lucide-vue-next'
import { PERMISSION_MODES } from '~/components/chat/ChatRunMenu.vue'
import type { PermissionMode } from '~/types/chat'
import type { Orchestration, OrchestrationSettings } from '~/types/orchestration'
import { MAX_PARALLEL, MAX_REVIEW_ROUNDS } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { useGit } from '~/stores/git'
import { isEnvPath } from '~/utils/envPath'
import { CI_WAIT_MINUTES, checksCi } from '~/utils/orchestratorView'

const props = defineProps<{ run: Orchestration }>()
const orch = useOrchestrator()
const git = useGit()
const { t } = useI18n()
const id = useId()
const settings = computed(() => props.run.settings)
const readOnly = computed(() => props.run.workflow?.readOnly)
const auto = ref(false)
const modes = computed(() => (Object.keys(PERMISSION_MODES) as PermissionMode[]).map(value => ({
  value, icon: PERMISSION_MODES[value].icon, label: t(`general.modes.${value}.label`), hint: t(`chat.run.modes.${value}`),
})))
const turns = [0, 1, 2, 3, 4].map(value => ({ value, label: String(value) }))
const canIsolate = computed(() => {
  const state = git.status(props.run.projectPath)
  return !state || state.vcs === 'git' && state.isRepo
})
const workspace = computed(() => settings.value.workspace ?? 'shared')
const options = computed(() => (['shared', 'isolated', 'hybrid'] as const).map(value => ({
  value, label: t('setupUI.' + value),
  disabled: props.run.status !== 'draft' || (value !== 'shared' && !canIsolate.value),
})))
const set = (settings: Partial<OrchestrationSettings>) => orch.update(props.run.id, { settings })
function permission(mode: PermissionMode) {
  if (mode === 'auto') auto.value = true
  else set({ mode })
}
const rounds = computed(() => settings.value.reviewRounds)
/** Waiting for CI is offered only where the run checks it; off unless chosen (`settings.ciWaitMs`). */
const ciWaits = computed(() => CI_WAIT_MINUTES.map(n => ({ value: n * 60_000, label: n ? t('setupUI.ciWaitMinutes', { n }) : t('setupUI.ciWaitOff') })))
const ciWait = computed(() => {
  const ms = settings.value.ciWaitMs ?? 0
  return ciWaits.value.some(o => o.value === ms) ? ms : 0
})
const extra = computed(() => settings.value.extraTurns ?? 0)
const controls = computed(() => [
  { key: 'reviewRounds', label: t('setupUI.rounds'), value: rounds.value, min: 0, max: MAX_REVIEW_ROUNDS },
  ...(!props.run.format ? [{ key: 'parallel', label: t('orchestrator.setup.parallel'), value: settings.value.parallel, min: 1, max: MAX_PARALLEL }] : []),
])
</script>

<template>
  <div class="set">
    <h3>{{ t('setupUI.execution') }}</h3>
    <OrchestratorWhere v-if="isEnvPath(run.projectPath)" :run="run" @auto="auto = true" />
    <UiField v-else :label="t('orchestrator.where.label')">
      <div class="location input"><Laptop :size="15" /> {{ t('setupUI.local') }}</div>
    </UiField>
    <template v-if="!readOnly">
      <UiField :for="id + '-mode'" :label="t('orchestrator.setup.mode')" :hint="t(`general.modes.${settings.mode}.hint`)">
        <OrchestratorSelect :id="id + '-mode'" size="field" :label="t('orchestrator.setup.mode')"
          :model-value="settings.mode" :options="modes" @update:model-value="permission" />
      </UiField>
      <UiField v-if="run.format" :label="t('setupUI.workspace')" :hint="t('setupUI.' + workspace + 'Hint')">
        <SettingsSegmented :model-value="workspace" :options="options" :label="t('setupUI.workspace')" @update:model-value="workspace => set({ workspace })" />
        <p v-if="!canIsolate">{{ t('setupUI.gitOnly') }}</p>
      </UiField>
    </template>
    <p v-else>{{ t('setupUI.readOnly') }}</p>
    <div class="line">
      <span :id="id + '-unattended'">{{ t('runUI.unattended') }}</span>
      <SettingsSwitch :model-value="!!settings.unattended" :labelledby="id + '-unattended'" @update:model-value="unattended => set({ unattended })" />
    </div>
    <p>{{ t('runUI.unattendedHint') }}</p>
    <p v-if="settings.unattended && !readOnly && settings.mode !== 'auto'">{{ t('runUI.unattendedAsks') }}</p>
    <OrchestratorWorkers v-if="run.format && run.status === 'paused' && run.workerGroups?.length" :run="run" :defaults="run.personas[0]!" />

    <h3>{{ t('setupUI.review') }}</h3>
    <div v-for="c in controls" :key="c.key" class="line">
      <span :id="id + c.key">{{ c.label }}</span>
      <div class="step" role="group" :aria-labelledby="id + c.key">
        <UiIconButton size="sm" :label="t('orchestrator.setup.fewer')" :disabled="c.value <= c.min" @click="set({ [c.key]: c.value - 1 })"><Minus /></UiIconButton>
        <span class="tabular" aria-live="polite">{{ c.value }}</span>
        <UiIconButton size="sm" :label="t('orchestrator.setup.more')" :disabled="c.value >= c.max" @click="set({ [c.key]: c.value + 1 })"><Plus /></UiIconButton>
      </div>
    </div>
    <p v-if="!rounds">{{ t('setupUI.zero') }}</p>
    <p v-else-if="!run.personas.some(p => p.role === 'reviewer')">{{ t('setupUI.none') }}</p>
    <template v-if="run.format">
      <div class="line">
        <span :id="id + '-tests'">{{ t('setupUI.tests') }}</span>
        <SettingsSwitch :model-value="!!settings.requireTests" :labelledby="id + '-tests'" @update:model-value="requireTests => set({ requireTests })" />
      </div>
      <div class="line">
        <span :id="id + '-hold'">{{ t('setupUI.blockers') }}</span>
        <SettingsSwitch :model-value="settings.holdBlockers !== false" :labelledby="id + '-hold'" @update:model-value="holdBlockers => set({ holdBlockers })" />
      </div>
    </template>
    <template v-if="run.format && run.personas.some(p => p.role === 'lead' && p.agent === 'codex') && run.personas.some(p => p.role === 'worker')">
      <div class="line">
        <span :id="id + '-early'">{{ t('runUI.earlyReview') }}</span>
        <SettingsSwitch :model-value="!!settings.earlyReview" :labelledby="id + '-early'" @update:model-value="earlyReview => set({ earlyReview })" />
      </div>
      <p>{{ t('runUI.earlyHint') }}</p>
    </template>
    <details :open="!!extra || settings.signOff || settings.recheckApprovers || settings.continueBlockedReviews">
      <summary>{{ t('setupUI.advanced') }}</summary>
      <template v-if="run.format">
        <div class="line">
          <span :id="id + '-approval'">{{ t('setupUI.signOff') }}</span>
          <SettingsSwitch :model-value="!!settings.signOff" :labelledby="id + '-approval'" @update:model-value="signOff => set({ signOff })" />
        </div>
        <template v-if="rounds && run.personas.some(p => p.role === 'reviewer')">
          <div class="line">
            <span :id="id + '-recheck'">{{ t('setupUI.recheckApprovers') }}</span>
            <SettingsSwitch :model-value="!!settings.recheckApprovers" :labelledby="id + '-recheck'" @update:model-value="recheckApprovers => set({ recheckApprovers })" />
          </div>
          <p>{{ t('setupUI.recheckApproversHint') }}</p>
        </template>
        <div class="line">
          <label :for="id + '-extra'">{{ t('setupUI.turns') }}</label>
          <OrchestratorSelect :id="id + '-extra'" size="count" :label="t('setupUI.turns')" :model-value="extra"
            :options="turns" @update:model-value="extraTurns => set({ extraTurns })" />
        </div>
      </template>
      <template v-if="rounds && run.personas.some(p => p.role === 'reviewer' && p.agent === 'codex')">
        <div class="line">
          <span :id="id + '-blocked'">{{ t('orchestrator.setup.continueBlocked') }}</span>
          <SettingsSwitch :model-value="!!settings.continueBlockedReviews" :labelledby="id + '-blocked'" @update:model-value="continueBlockedReviews => set({ continueBlockedReviews })" />
        </div>
        <p>{{ t('orchestrator.setup.continueBlockedHint') }}</p>
      </template>
    </details>

    <h3>{{ t('setupUI.context') }}</h3>
    <div class="line" :title="t('orchestrator.setup.freshHint')">
      <span :id="id + '-fresh'">{{ t('orchestrator.setup.fresh') }}</span>
      <SettingsSwitch :model-value="settings.freshPhases !== false" :labelledby="id + '-fresh'" @update:model-value="freshPhases => set({ freshPhases })" />
    </div>
    <template v-if="!readOnly">
      <div class="line" :title="t('orchestrator.setup.commitHint')">
        <span :id="id + '-commit'">{{ t('orchestrator.setup.commit') }}</span>
        <SettingsSwitch :model-value="settings.commit" :labelledby="id + '-commit'" @update:model-value="commit => set({ commit })" />
      </div>
      <OrchestratorTracker :run="run" />
      <template v-if="run.format && checksCi(run)">
        <div class="line">
          <label :for="id + '-ci'">{{ t('setupUI.ciWait') }}</label>
          <OrchestratorSelect :id="id + '-ci'" size="count" :label="t('setupUI.ciWait')" :model-value="ciWait"
            :options="ciWaits" @update:model-value="ciWaitMs => set({ ciWaitMs })" />
        </div>
        <p>{{ t('setupUI.ciWaitHint') }}</p>
      </template>
      <template v-if="run.tracker && settings.commit">
        <div class="line">
          <span :id="id + '-push'">{{ t('orchestrator.setup.push') }}</span>
          <SettingsSwitch :model-value="!!run.tracker.push" :labelledby="id + '-push'" @update:model-value="orch.setPush(run.id, $event)" />
        </div>
        <p>{{ t('orchestrator.setup.pushHint') }}</p>
      </template>
    </template>
    <UiDialog :open="auto" :title="t('general.modes.auto.label')" @close="auto = false">
      {{ t('setupUI.auto') }}
      <template #footer>
        <UiButton variant="ghost" @click="auto = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="primary" @click="set({ mode: 'auto' }); auto = false">{{ t('orchestrator.where.check.toAuto') }}</UiButton>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped>
.set { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-3); min-width: 0; font-size: var(--text-sm); }
.set :deep(.field + .field) { margin-top: 0; }
.set :deep(.seg) { display: flex; flex-wrap: wrap; }
.set :deep(.seg__opt) { flex: 1 1 0; }
.set :deep(.seg__face) { width: 100%; justify-content: center; padding-inline: var(--space-1); }
h3 { margin: 0; font-size: var(--text-lg); font-weight: 620; }
h3:not(:first-child) { margin-top: var(--space-2); padding-top: var(--space-4); border-top: 1px solid var(--line); }
.location, .step { display: flex; align-items: center; gap: var(--space-2); }
.step { flex: none; border: 1px solid var(--line); border-radius: var(--radius-sm); }
.line { display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); min-height: 24px; }
.tabular { min-width: 2ch; text-align: center; }
p, summary { margin: 0; color: var(--fg-subtle); font-size: var(--text-xs); }
summary { cursor: pointer; }
details .line { margin-block: var(--space-2); }
</style>
