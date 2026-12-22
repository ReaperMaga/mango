<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { PermissionMode } from '~/types/chat'
import type { Orchestration, OrchestrationSettings, WorkerGroup } from '~/types/orchestration'
import { MAX_PARALLEL, MAX_REVIEW_ROUNDS } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { useGit } from '~/stores/git'
import { isEnvPath } from '~/utils/envPath'
import { CI_WAIT_MINUTES, checksCi } from '~/utils/orchestratorView'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/** How a run goes about its work, as rows: in its setup, and in a dialog while it rests. What most runs never touch is behind "More options". */
const props = defineProps<{ run: Orchestration }>()
const orch = useOrchestrator()
const threads = useThreads()
const git = useGit()
const { t, modelText } = useOrchestratorWords()
const settings = computed(() => props.run.settings)
const draft = computed(() => props.run.status === 'draft')
const readOnly = computed(() => props.run.workflow?.readOnly)
const set = (settings: Partial<OrchestrationSettings>) => orch.update(props.run.id, { settings })
const has = (role: string, agent?: string) => props.run.personas.some(p => p.role === role && (!agent || p.agent === agent))
const more = ref(false)

const canIsolate = computed(() => {
  const state = git.status(props.run.projectPath)
  return !state || state.vcs === 'git' && state.isRepo
})
const workspace = computed(() => settings.value.workspace ?? 'shared')
const spaces = computed(() => (['shared', 'isolated', 'hybrid'] as const).map(value => ({ value, label: t(`teamUI.set.space_${value}`), hint: t(`setupUI.${value}Hint`), disabled: !draft.value || (value !== 'shared' && !canIsolate.value) })))

const auto = ref(false)
const modes = computed(() => (['plan', 'ask', 'edits', 'auto'] as const).map(value => ({ value: value as PermissionMode, label: t(`general.modes.${value}.label`), hint: t(`chat.run.modes.${value}`) })))
function permission(mode: PermissionMode) {
  if (mode === 'auto' && settings.value.mode !== 'auto') auto.value = true
  else set({ mode })
}
const count = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ value: from + i, label: String(from + i) }))
/** Waiting for CI is offered only where the run checks it; off unless chosen (`settings.ciWaitMs`). */
const ciWaits = computed(() => CI_WAIT_MINUTES.map(n => ({ value: n * 60_000, label: n ? t('setupUI.ciWaitMinutes', { n }) : t('setupUI.ciWaitOff') })))
const ciWait = computed(() => ciWaits.value.some(o => o.value === settings.value.ciWaitMs) ? settings.value.ciWaitMs! : 0)

/* ---------- what new members start on ---------- */
const defaults = computed(() => {
  const d = props.run.defaults ?? props.run.personas.find(p => p.role === 'lead') ?? threads.defaultsFor(props.run.projectPath)
  return { agent: d.agent, model: d.model, effort: d.effort ?? null }
})
/** Members not on the defaults now: those "Apply to all" would change. It asks once more, for a few seconds. */
const differing = computed(() => props.run.personas.filter(p => p.agent !== defaults.value.agent || p.model !== defaults.value.model || (p.effort ?? null) !== defaults.value.effort).length)
const confirming = ref(false)
let calm: ReturnType<typeof setTimeout> | undefined
function applyAll() {
  clearTimeout(calm)
  confirming.value = !confirming.value
  if (confirming.value) { calm = setTimeout(() => (confirming.value = false), 4000); return }
  // A run whose defaults were never chosen shows its lead's (or the project's): those become its defaults first.
  if (!props.run.defaults) orch.setDefaults(props.run.id, defaults.value)
  orch.applyDefaults(props.run.id)
}
onBeforeUnmount(() => clearTimeout(calm))
const change = (group: WorkerGroup, patch: Partial<WorkerGroup>) => orch.setGroups(props.run.id, props.run.workerGroups!.map(g => (g.id === group.id ? { ...g, ...patch } : g)))
</script>

<template>
  <div class="rs">
    <OrchestratorWhere v-if="isEnvPath(run.projectPath)" :run="run" @auto="auto = true" />
    <SettingsRow v-slot="{ labelId }" :label="t('teamUI.set.alone')" :hint="t(settings.unattended && !readOnly && settings.mode !== 'auto' ? 'runUI.unattendedAsks' : 'teamUI.set.aloneHint')"><UiSwitch :model-value="!!settings.unattended" :labelledby="labelId" @update:model-value="unattended => set({ unattended })" /></SettingsRow>
    <SettingsRow v-if="draft" v-slot="{ labelId }" :label="t('teamUI.set.plan')" :hint="t('teamUI.set.planHint')"><UiSwitch :model-value="!!settings.planFirst" :labelledby="labelId" @update:model-value="planFirst => set({ planFirst })" /></SettingsRow>
    <SettingsRow v-if="!draft && !readOnly" v-slot="{ labelId }" :label="t('orchestrator.setup.mode')" :hint="t(`general.modes.${settings.mode}.hint`)"><UiSelect :model-value="settings.mode" :labelledby="labelId" :label="t('orchestrator.setup.mode')" :options="modes" @update:model-value="permission" /></SettingsRow>
    <SettingsRow v-if="!readOnly" v-slot="{ labelId }" :label="t('orchestrator.setup.commit')"><UiSwitch :model-value="settings.commit" :labelledby="labelId" @update:model-value="commit => set({ commit })" /></SettingsRow>
    <p v-else class="m-set rs__note m-second">{{ t('setupUI.readOnly') }}</p>
    <SettingsRow v-if="run.format" v-slot="{ labelId }" :label="t('teamUI.set.tests')" :hint="t('teamUI.set.testsHint')"><UiSwitch :model-value="!!settings.requireTests" :labelledby="labelId" @update:model-value="requireTests => set({ requireTests })" /></SettingsRow>
    <SettingsRow v-if="run.format && !readOnly && has('worker')" v-slot="{ labelId }" :label="t('teamUI.set.share')" :hint="canIsolate ? undefined : t('setupUI.gitOnly')" :disabled="!draft"><UiSelect :model-value="workspace" :labelledby="labelId" :label="t('teamUI.set.share')" :options="spaces" @update:model-value="workspace => set({ workspace })" /></SettingsRow>
    <OrchestratorTracker v-if="!readOnly" :run="run" />
    <button type="button" class="m-set is-go" :aria-expanded="more" @click="more = !more">
      <span><span>{{ t('teamUI.set.more') }}</span><span class="m-set__s">{{ t('teamUI.set.moreHint') }}</span></span><span class="m-set__c"><ChevronRight class="rs__c" :class="{ 'is-open': more }" /></span>
    </button>
    <template v-if="more">
      <SettingsRow v-slot="{ labelId }" :label="t('setupUI.rounds')" :hint="!settings.reviewRounds ? t('setupUI.zero') : !has('reviewer') ? t('setupUI.none') : t('teamUI.set.roundsHint')"><UiSelect :model-value="settings.reviewRounds" :labelledby="labelId" :label="t('setupUI.rounds')" :options="count(0, MAX_REVIEW_ROUNDS)" @update:model-value="reviewRounds => set({ reviewRounds })" /></SettingsRow>
      <SettingsRow v-if="!run.format" v-slot="{ labelId }" :label="t('orchestrator.setup.parallel')" :hint="t('orchestrator.setup.parallelHint')"><UiSelect :model-value="settings.parallel" :labelledby="labelId" :label="t('orchestrator.setup.parallel')" :options="count(1, MAX_PARALLEL)" @update:model-value="parallel => set({ parallel })" /></SettingsRow>
      <template v-if="run.format">
        <SettingsRow v-slot="{ labelId }" :label="t('setupUI.signOff')"><UiSwitch :model-value="!!settings.signOff" :labelledby="labelId" @update:model-value="signOff => set({ signOff })" /></SettingsRow>
        <SettingsRow v-slot="{ labelId }" :label="t('setupUI.blockers')"><UiSwitch :model-value="settings.holdBlockers !== false" :labelledby="labelId" @update:model-value="holdBlockers => set({ holdBlockers })" /></SettingsRow>
        <SettingsRow v-if="settings.reviewRounds && has('reviewer')" v-slot="{ labelId }" :label="t('setupUI.recheckApprovers')" :hint="t('setupUI.recheckApproversHint')"><UiSwitch :model-value="!!settings.recheckApprovers" :labelledby="labelId" @update:model-value="recheckApprovers => set({ recheckApprovers })" /></SettingsRow>
        <SettingsRow v-if="has('lead', 'codex') && has('worker')" v-slot="{ labelId }" :label="t('runUI.earlyReview')" :hint="t('runUI.earlyHint')"><UiSwitch :model-value="!!settings.earlyReview" :labelledby="labelId" @update:model-value="earlyReview => set({ earlyReview })" /></SettingsRow>
        <SettingsRow v-slot="{ labelId }" :label="t('setupUI.turns')"><UiSelect :model-value="settings.extraTurns ?? 0" :labelledby="labelId" :label="t('setupUI.turns')" :options="count(0, 4)" @update:model-value="extraTurns => set({ extraTurns })" /></SettingsRow>
      </template>
      <SettingsRow v-if="settings.reviewRounds && has('reviewer', 'codex')" v-slot="{ labelId }" :label="t('orchestrator.setup.continueBlocked')" :hint="t('orchestrator.setup.continueBlockedHint')"><UiSwitch :model-value="!!settings.continueBlockedReviews" :labelledby="labelId" @update:model-value="continueBlockedReviews => set({ continueBlockedReviews })" /></SettingsRow>
      <SettingsRow v-slot="{ labelId }" :label="t('orchestrator.setup.fresh')" :hint="t('orchestrator.setup.freshHint')"><UiSwitch :model-value="settings.freshPhases !== false" :labelledby="labelId" @update:model-value="freshPhases => set({ freshPhases })" /></SettingsRow>
      <SettingsRow v-if="!readOnly && run.format && checksCi(run)" v-slot="{ labelId }" :label="t('setupUI.ciWait')" :hint="t('setupUI.ciWaitHint')"><UiSelect :model-value="ciWait" :labelledby="labelId" :label="t('setupUI.ciWait')" :options="ciWaits" @update:model-value="ciWaitMs => set({ ciWaitMs })" /></SettingsRow>
      <SettingsRow v-if="!readOnly && run.tracker && settings.commit" v-slot="{ labelId }" :label="t('orchestrator.setup.push')" :hint="t('orchestrator.setup.pushHint')"><UiSwitch :model-value="!!run.tracker.push" :labelledby="labelId" @update:model-value="orch.setPush(run.id, $event)" /></SettingsRow>
      <SettingsRow v-if="draft" :label="t('orchestrator.setup.defaults')" :hint="t('teamUI.set.defaultsHint')" stacked>
        <div class="rs__d">
          <OrchestratorRunPicker columns :project-path="run.projectPath" :agent="defaults.agent" :model="defaults.model" :effort="defaults.effort" @change="v => orch.setDefaults(run.id, v)" />
          <UiButton :disabled="!differing" @click="applyAll">{{ confirming ? t('orchestrator.setup.applyConfirm', { n: differing }, differing) : t('orchestrator.setup.applyAll') }}</UiButton>
        </div>
      </SettingsRow>
    </template>
    <template v-if="run.format && run.status === 'paused'">
      <SettingsRow v-for="g in run.workerGroups" :key="g.id" :label="t('teamUI.set.workers', { n: g.count }, g.count)" :aside="modelText(g.agent, g.model, run.projectPath)" stacked>
        <div class="rs__d"><OrchestratorRunPicker columns :project-path="run.projectPath" :agent="g.agent" :model="g.model" :effort="g.effort" @change="v => change(g, v)" /></div>
      </SettingsRow>
    </template>
    <UiDialog :open="auto" :title="t('general.modes.auto.label')" @close="auto = false">
      <p>{{ t('setupUI.auto') }}</p>
      <template #footer>
        <UiButton variant="ghost" @click="auto = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="primary" @click="set({ mode: 'auto' }); auto = false">{{ t('orchestrator.where.check.toAuto') }}</UiButton>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped>
.rs__c { width: 16px; height: 16px; color: var(--fg-subtle); }
.rs__c.is-open { transform: rotate(90deg); }
.rs__note { margin: 0; }
.rs__d { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 16px; align-items: end; width: 100%; }
.rs__d > :only-child { grid-column: 1 / -1; }
</style>
