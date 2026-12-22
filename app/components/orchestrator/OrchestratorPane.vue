<script setup lang="ts">
import { ArrowLeft, Inbox, Sparkles, Network, TriangleAlert } from 'lucide-vue-next'
import { openExternal } from '~/composables/useBackend'
import { isEnvPath } from '~/utils/envPath'
import { parseOrchestratorTab } from '~/utils/orchestratorTabs'
import { graphNote, graphTitle } from '~/utils/runGraph'
import { closureWait, followUpNeeded, recoveryAdvice, recoveryFailure, runHeader, runOutcomeView, runRipeness, runState, runTone } from '~/utils/orchestratorView'
import { formatDuration, useNow } from '~/utils/time'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A project's Orchestrator, as a tab in the main pane. It shows the project's current run: its setup while
 * a draft, its overview once started; an earlier run can be looked at in its place. With no run, it says
 * what the Orchestrator does and offers to set up a team.
 */
const props = defineProps<{ tabId: string; paneId: string; split: boolean; active: boolean }>()

const orch = useOrchestrator()
const { t, stateText } = useOrchestratorWords()

const projectPath = computed(() => parseOrchestratorTab(props.tabId)?.projectPath ?? '')
const current = computed(() => orch.current(projectPath.value))
/** An archived run looked at in place of the current one. */
const viewing = ref<string | null>(null)
const archived = computed(() => {
  const o = viewing.value ? orch.byId(viewing.value) : null
  return o?.archived ? o : null
})
watch(() => orch.archivedFor(projectPath.value).map(o => o.id).join(), () => {
  if (viewing.value && !archived.value) viewing.value = null
})
const run = computed(() => archived.value ?? current.value)
const ui = provideRunWorkspace(() => run.value, () => props.paneId)
const needs = computed(() => run.value?.decisions?.filter(d => d.status === 'pending') ?? [])
const inboxCount = computed(() => needs.value.length + (run.value ? teamPrompts(run.value).length : 0))
watchEffect(() => {
  const target = decisionTarget.value
  if (target && props.active && current.value?.id === target.run) {
    viewing.value = null
    ui.ask = false
    decisionTarget.value = null
    nextTick(() => ui.go({ view: target.view, phase: target.phase }))
  }
})
const header = computed(() => run.value && runHeader(run.value))
const inGraph = computed(() => ui.current.view === 'graph')
const displayedTitle = computed(() => inGraph.value ? graphTitle(run.value?.title) : run.value?.title)
const displayedHeading = computed(() => inGraph.value ? graphTitle(header.value?.title) : header.value?.title)

/* Time running and relative times move on by themselves. */
const now = useNow(10_000)
const stats = computed(() => {
  void now.value
  return run.value ? orch.statsOf(run.value.id) : null
})
const state = computed(() => (run.value ? runState(run.value, stats.value, !!orch.pausing[run.value.id]) : null))

/** Why an ending is not simply done, in one line beside the state (the overview lists the rest). */
const outcomeReason = computed(() => {
  const v = run.value && runOutcomeView(run.value, stats.value?.job ?? null)
  if (!v || !['incomplete', 'unverified', 'exceptions'].includes(v.result)) return null
  const r = v.reasons.find(x => x !== 'outstanding') ?? v.reasons[0]
  return r ? t(`runUI.why_${r}`) : null
})

/**
 * Why it paused or failed, in the person's language (the engine's note). The incomplete completion gate's own note is
 * the engine's English hold text: the overview lists its reasons translated, so it never shows here, whatever the next
 * job is. Once a follow-up is saved for it, the header says it waits for Resume instead.
 */
const diagnostic = computed(() => {
  const o = run.value
  if (!o) return null
  const advice = recoveryAdvice(o, stats.value?.job)
  const failure = recoveryFailure(o)
  if (failure !== null && (o.outcome?.kind === 'incomplete' || advice === 'queued')) {
    return [t(`runUI.${failure.message}`), failure.detail].filter(Boolean).join(' ')
  }
  if (advice === 'queuedHeld') return t('runUI.queuedHeld')
  if (advice === 'queued') return t('runUI.followUpQueued')
  if (advice === 'reviewCap' || advice === 'mandatoryCap' || advice === 'reviewLimit') return null
  if (o.outcome?.kind === 'incomplete' && !o.noteCode) return null
  // A stop, a closed Mango or a lost coordinator on top of the incomplete gate: their notes advise Resume, which would only
  // hold again. The state names the interruption and the overview the follow-up it needs.
  if (followUpNeeded(o) && ['stopped', 'closed', 'coordinatorGone'].includes(o.noteCode?.code ?? '')) return null
  return orch.noteOf(o.id)
})
/* Engine notes and tracker problems can quote agent or tool output: beside the graph they pass its privacy boundary. */
const note = computed(() => inGraph.value ? graphNote(diagnostic.value) : diagnostic.value)
const trackerProblem = computed(() => inGraph.value ? graphNote(run.value?.tracker?.problem) : run.value?.tracker?.problem)
/** Another computer drives it (a remote project's run, mirrored into the environment): looked at here, not controlled. */
const elsewhere = computed(() => !!run.value && orch.drivenElsewhere(run.value.id))
/** The environment's coordinator owns the record but accepts Pause, Stop, messages and goal changes. */
const inEnvironment = computed(() => !!run.value && orch.drivenByEnvironment(run.value.id))

/**
 * The run's controls. A run held on a decision hands control to the decision inbox, except a wait on closure decisions
 * alone (sign-off, or findings the review limit left open): its settings stay reachable so the review limit can rise,
 * and Resume goes on once the record has work again. Archived runs and runs another computer drives keep no controls.
 */
const controls = computed(() => !!run.value && !archived.value && (!elsewhere.value || inEnvironment.value) &&
  !(run.value.waiting && run.value.status === 'paused' && needs.value.length && !closureWait(run.value)))

/* A paused or failed run's settings can change (the store allows it); they open in a dialog. */
const showSettings = ref(false)
const settingsEditable = computed(() => !!run.value && !archived.value && !elsewhere.value && (run.value.status === 'paused' || run.value.status === 'failed'))
watch(settingsEditable, (ok) => { if (!ok) showSettings.value = false })
watch(() => run.value?.id, () => { showSettings.value = false })
/**
 * A remote project's run that stopped while it ran (Mango closed, or the computer driving it went quiet): Resume here
 * drives it from this computer, which the person should know before pressing it.
 */
const takeOver = computed(() => !!run.value && isEnvPath(run.value.projectPath) && run.value.settings.where !== 'environment'
  && run.value.status === 'paused' && run.value.noteCode?.code === 'closed')

/** An issue opens in the system browser: only an https link. */
function openIssue(url: string) {
  if (/^https:\/\//i.test(url)) openExternal(url).catch(() => {})
}

function rename(e: Event) {
  if (run.value && !inGraph.value) orch.update(run.value.id, { title: (e.target as HTMLInputElement).value })
}
function setUp() {
  viewing.value = null
  orch.enable(projectPath.value)
}
</script>

<template>
  <section class="orc" :class="{ 'is-active': active }" :aria-label="t('orchestrator.name')">
    <OrchestratorSetup v-if="run?.status === 'draft' && !archived" :key="run.id" :run="run">
      <OrchestratorHistory :project-path="projectPath" :viewing="viewing" @view="viewing = $event" />
    </OrchestratorSetup>
    <div v-else-if="run && state && header" class="orc__col">
      <header class="orc__head island">
        <div class="orc__line">
          <div class="orc__titles">
            <input
              class="orc__title"
              type="text"
              maxlength="200"
              :value="displayedTitle"
              :placeholder="displayedHeading"
              :aria-label="t('orchestrator.titleLabel')"
              :title="displayedHeading"
              :readonly="inGraph || elsewhere || !!archived"
              spellcheck="false"
              autocomplete="off"
              @change="rename"
              @keydown.enter="($event.target as HTMLInputElement).blur()"
            >
            <p class="orc__state" :title="stateText(state)">
              <UiRipenessDot :status="needs.length ? 'waiting' : runRipeness(state)" :size="12" />
              <span class="orc__state-text" :class="[needs.length ? 'is-waiting' : runTone(state) && `is-${runTone(state)}`, { 'is-whole': outcomeReason }]">{{ needs.some(d => d.kind === 'plan') ? t('runUI.awaiting') : stateText(state) }}</span>
              <span v-if="outcomeReason" class="orc__spent orc__reason" :title="outcomeReason">{{ outcomeReason }}</span>
              <span v-if="run.status === 'running' && run.unattended?.retryAt" class="orc__spent tabular">{{ t('runUI.retryAt', { time: new Date(run.unattended.retryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }) }}</span>
              <span v-if="elsewhere" class="orc__spent orc__elsewhere">{{ inEnvironment ? t('orchestrator.overview.inEnvironment') : t('orchestrator.overview.elsewhere') }}</span>
              <span v-if="stats && stats.activeMs >= 1000" class="orc__spent tabular">{{ t('orchestrator.overview.spent', { time: formatDuration(stats.activeMs) }) }}</span>
              <!-- Planning on GitHub, chosen at setup: read-only here, with the run's own issue. -->
              <span v-if="run.tracker" class="orc__spent orc__gh" :title="run.tracker.repo">
                <span>{{ run.tracker.repo ? t('orchestrator.overview.plansOn', { repo: run.tracker.repo }) : t('orchestrator.overview.plansOnPlain') }}</span>
                <a
                  v-if="run.tracker.issue"
                  class="orc__issue tabular"
                  :href="run.tracker.issue.url"
                  :title="t('orchestrator.overview.runIssue')"
                  @click.prevent="openIssue(run.tracker.issue.url)"
                >#{{ run.tracker.issue.number }}</a>
              </span>
            </p>
          </div>
          <div class="orc__actions">
            <OrchestratorGoal :key="run.id" :run="run" />
            <OrchestratorMessages :key="'messages-' + run.id" :run="run" />
            <UiButton class="orc__ask" size="sm" :variant="ui.ask ? 'secondary' : 'ghost'" :title="t('runUI.ask')" :aria-label="t('runUI.ask')" :aria-pressed="ui.ask" @click="ui.ask = !ui.ask"><Sparkles /><span class="action-label">{{ t('runUI.ask') }}</span></UiButton>
            <UiButton v-if="run.format === 2 || inboxCount" class="orc__needs" :class="{ 'has-needs': inboxCount }" size="sm" :variant="inboxCount ? 'secondary' : 'ghost'" :title="t('runUI.needs')" :aria-label="t('runUI.needs') + ' ' + inboxCount" @click="showDecisionInbox(run.id)">
              <Inbox /><span v-if="inboxCount" class="action-label">{{ t('runUI.needs') }}</span><span v-if="inboxCount" class="tabular">{{ inboxCount }}</span>
            </UiButton>
            <OrchestratorHistory :project-path="projectPath" :viewing="viewing" @view="viewing = $event" />
            <UiButton v-if="run.waiting && run.status === 'paused' && ui.current.view !== 'plan' && needs.some(d => d.kind === 'plan')" size="sm" @click="ui.go({ view: 'plan' })">{{ t('runUI.reviewPlan') }}</UiButton>
            <OrchestratorControls v-if="controls" :run="run" :settings-open="showSettings" @settings="showSettings = !showSettings" />
          </div>
        </div>
        <span v-if="!run.format" class="orc__spent">{{ t('runUI.legacy') }}</span>

        <div v-if="archived" class="orc__archived" role="note">
          <span>{{ t('orchestrator.history.viewing') }}</span>
          <UiButton size="sm" variant="ghost" @click="viewing = null"><ArrowLeft /> {{ t('orchestrator.history.back') }}</UiButton>
        </div>
        <!-- The last write to GitHub that failed (the engine's words for it): advice, not a failure of the run. -->
        <p v-if="trackerProblem" class="orc__tracker-problem" role="status"><TriangleAlert aria-hidden="true" /><span>{{ trackerProblem }}</span></p>
        <p v-if="note && !(run.waiting && needs.length)" class="orc__note selectable" :class="{ 'is-failed': run.status === 'failed' }" role="status">{{ note }}</p>

        <p v-if="takeOver" class="orc__takeover" role="note">{{ t('orchestrator.overview.takeOver') }}</p>
      </header>
      <UiDialog :open="showSettings && settingsEditable" :title="t('orchestrator.setup.settings')" @close="showSettings = false">
        <OrchestratorSettings :run="run" />
        <template #footer><UiButton @click="showSettings = false">{{ t('common.actions.done') }}</UiButton></template>
      </UiDialog>
      <OrchestratorOverview :key="run.id" :run="run" :stats="stats" :state="state" :readonly="!!archived || elsewhere" />
    </div>

    <div v-else class="orc__col orc__col--empty island">
      <div class="orc__empty">
        <Network class="orc__empty-icon" aria-hidden="true" />
        <h2 class="orc__empty-title">{{ t('orchestrator.empty.title') }}</h2>
        <p class="orc__empty-body">{{ t('orchestrator.empty.body') }}</p>
        <UiButton variant="primary" @click="setUp">{{ t('orchestrator.empty.setUp') }}</UiButton>
      </div>
      <OrchestratorHistory :project-path="projectPath" :viewing="viewing" @view="id => (viewing = id)" />
    </div>
  </section>
</template>

<style scoped>
/* The tab already owns the workspace frame. Size these columns to the pane, including in splits. */
.orc {
  flex: 1;
  min-height: 0;
  overflow: auto;
  container: orc / size;
  background: var(--island-seam);
  --orc-pad: var(--space-5);
}
.orc__col { display: flex; flex-direction: column; height: 100%; gap: var(--island-gap); }
.orc__head { flex: none; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-2); padding: var(--space-3) var(--orc-pad); max-height: max(45%, 148px); overflow: auto; }
.orc__line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.orc__actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); min-width: 0; }
.orc__actions .orc__ask[aria-pressed=true] { color: var(--accent-ink); background: var(--accent-soft); border-color: var(--accent-line); }
.orc__ask svg { transition: transform var(--dur-med) var(--ease-out); }
.orc__ask[aria-pressed=true] svg { transform: rotate(12deg); }
.orc__titles { flex: 1 1 280px; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); align-items: center; }
.orc__title {
  width: fit-content;
  field-sizing: content;
  max-width: 100%;
  min-width: 8ch;
  height: 32px;
  margin-left: calc(var(--space-2) * -1);
  padding: 0 var(--space-2);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: none;
  font: inherit;
  font-size: var(--text-xl);
  font-weight: 620;
  letter-spacing: -0.015em;
  color: var(--fg);
  text-overflow: ellipsis;
  transition: border-color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}
.orc__title::placeholder { color: var(--fg); }
.orc__title:hover { background: var(--bg-hover); }
.orc__title:focus { outline: none; background: var(--bg-inset); border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.orc__state { display: flex; align-items: center; gap: var(--space-2); margin: 0; min-width: 0; overflow: hidden; font-size: var(--text-sm); }
/* The state's words stay whole; the time and the GitHub line give way first. */
.orc__state-text { min-width: 0; font-weight: 560; color: var(--fg-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.orc__state-text.is-running { color: var(--ripe-running-fg); }
.orc__state-text.is-waiting { color: var(--ripe-waiting-fg); }
.orc__state-text.is-done { color: var(--ripe-done-fg); }
.orc__state-text.is-error { color: var(--ripe-error-fg); }
.orc__spent { max-width: 100%; color: var(--fg-faint); white-space: nowrap; }
.orc__spent::before { content: '·'; margin-right: var(--space-2); }
.orc__elsewhere { color: var(--fg-muted); white-space: nowrap; }
/* The reason gives way before the state's words, never the other way round. */
.orc__state-text.is-whole { flex-shrink: 0; }
.orc__reason { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--fg-muted); }
.orc__takeover { margin: 0 0 0; font-size: var(--text-sm); color: var(--fg-muted); }
.orc__gh { display: flex; min-width: 0; align-items: center; }
.orc__gh:has(a) { flex: none; }
.orc__gh:has(a)::before { margin-right: 0; }
.orc__gh:has(a) span { display: none; }
.orc__gh span { overflow: hidden; text-overflow: ellipsis; }
.orc__issue { margin-left: 6px; color: var(--fg-subtle); text-decoration: none; padding: 1px 4px; border-radius: var(--radius-xs); }
.orc__issue:hover { color: var(--accent-ink); background: var(--bg-hover); }
.orc__issue:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 0; }
.orc__tracker-problem { display: flex; gap: 6px; margin: 0; font-size: var(--text-sm); color: var(--fg-muted); max-width: 90ch; overflow-wrap: anywhere; }
/* A warning the work goes on through: secondary text, the waiting grade only on its mark. */
.orc__tracker-problem svg { width: 14px; height: 14px; flex: none; margin-top: 3px; color: var(--ripe-waiting); }

.orc__archived { display: flex; align-items: center; gap: var(--space-3); margin-top: 0; font-size: var(--text-sm); color: var(--fg-subtle); }
.orc__note { overflow-wrap: anywhere; margin: 0 0 0; padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); font-size: var(--text-sm); color: var(--fg-muted); background: var(--bg-panel); box-shadow: inset 0 0 0 1px var(--line-soft); max-width: 90ch; }
.orc__note.is-failed { color: var(--ripe-error-fg); background: color-mix(in oklch, var(--ripe-error) 10%, transparent); box-shadow: none; }

/* No run: what it is and the way in, a little above the middle, then any earlier runs. */
.orc__col--empty { align-items: center; padding: 12cqh var(--orc-pad) var(--orc-pad); gap: var(--space-5); overflow: auto; }
.orc__empty { display: grid; justify-items: start; gap: var(--space-3); }
.orc__empty-icon { width: 22px; height: 22px; stroke-width: 1.75; color: var(--accent-ink); }
.orc__empty-title { margin: 0; font-size: var(--text-xl); font-weight: 620; letter-spacing: -0.015em; color: var(--fg); }
.orc__empty-body { margin: 0 0 var(--space-2); font-size: var(--text-md); line-height: var(--leading-chat); color: var(--fg-muted); max-width: 62ch; }

@container orc (max-width: 1320px) {
  .orc__actions :deep(.ctl .secondary-label), .orc__actions :deep(.hist .secondary-label) { display: none; }
  .orc__actions :deep(:is(.ctl, .hist) .btn:has(.secondary-label)) { padding-inline: var(--space-1); }
}
@container orc (max-width: 1080px) or (max-height: 620px) {
  .orc__head { padding: var(--space-2) var(--space-3); gap: var(--space-1); }
}
@container orc (max-width: 1000px) {
  .orc__titles { flex-basis: 100%; display: flex; gap: var(--space-2); }
  .orc__line { gap: var(--space-1); }
  .orc__title { font-size: var(--text-lg); max-width: 50%; height: 26px; }
  .orc__actions { flex: 1 1 100%; }
  .orc__actions :deep(.ctl) { margin-left: auto; }
}
@container orc (max-width: 820px) {
  .orc__actions :deep(.secondary-label) { display: none; }
  .orc__actions :deep(.btn:has(.secondary-label)) { padding-inline: var(--space-1); }
}
/* In a short split Ask replaces the workspace. Its Close button returns to the run. */
@container orc (max-width: 700px) and (max-height: 430px) {
  .orc__col:has(.ov--asking) .orc__head { display: none; }
}
@container orc (max-width: 590px) {
  .orc__actions :deep(.action-label) { display: none; }
  .orc__actions :deep(.btn:has(.action-label)) { padding-inline: var(--space-1); gap: var(--space-1); }
  .orc__state .orc__spent:not(.orc__gh, .orc__elsewhere) { display: none; }
  .orc__elsewhere { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
}
@container orc (451px <= width <= 590px) {
  .orc__actions > .btn[aria-pressed] .action-label { display: inline; }
}
@container orc (max-width: 450px) {
  .orc__head { padding-inline: var(--space-2); }
  .orc__actions :deep(.control-label) { display: none; }
  .orc__actions :deep(.btn:has(.control-label)) { padding-inline: var(--space-1); }
  .orc__title { max-width: 44%; }
  .orc__archived { flex-wrap: wrap; gap: var(--space-1); }
}
.orc__needs.has-needs { color: var(--ripe-waiting-fg); border-color: color-mix(in oklab, var(--ripe-waiting) 55%, transparent); background: color-mix(in oklab, var(--ripe-waiting) 7%, transparent); }
</style>
<style>
/* Keep the outgoing view out of layout and the focus order immediately. */
.run-swap-leave-active, .run-side-leave-active { display: none !important; }
.run-swap-enter-active, .run-side-enter-active {
  transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out);
}
.run-swap-enter-from { opacity: 0.35; transform: translateY(var(--space-1)); }
.run-side-enter-from { opacity: 0.25; transform: translateX(var(--space-3)); }
:is(.orc, .run-stack) :where(button, summary, a), .run-link,
:is(.orc, .run-stack) :is(.btn, .icon-btn) {
  transition-property: color, background-color, border-color, opacity, transform, scale;
  transition-duration: var(--dur-fast);
  transition-timing-function: var(--ease-out);
}
:is(.orc, .run-stack) :is(.btn, .icon-btn):enabled:active { scale: 0.97; }
.run-link:active { opacity: 0.7; }
/* Native expanders keep their usual behavior on older webviews. */
@supports (interpolate-size: allow-keywords) and selector(details::details-content) {
  .orc details::details-content {
    interpolate-size: allow-keywords;
    overflow: clip;
    overflow-clip-margin: var(--space-1);
    transition: block-size var(--dur-med) var(--ease-out), opacity var(--dur-fast) var(--ease-out), content-visibility var(--dur-med) allow-discrete;
  }
  .orc details:not([open])::details-content { block-size: 0; opacity: 0; }
  @media (prefers-reduced-motion: reduce) {
    .orc details::details-content { transition: none; }
  }
}
.run-stack { display: flex; flex-direction: column; min-width: 0; gap: var(--space-3); font-size: var(--text-sm); overflow-wrap: anywhere; }
.run-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); min-width: 0; }
.run-grow { flex: 1; min-width: 0; }
.run-muted { color: var(--fg-subtle); font-size: var(--text-xs); }
.run-title { margin: 0; color: var(--fg); font-size: var(--text-lg); font-weight: 620; }
.run-note { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; max-width: 75ch; }
.run-stack :is(p, h3, h4, h5) { margin: 0; }
.run-section { padding-top: var(--space-3); border-top: 1px solid var(--line-soft); }
.run-warning { color: var(--ripe-waiting-fg); }
.run-error { color: var(--ripe-error-fg); }
.run-ok { color: var(--ripe-done-fg); }
.run-input {
  max-width: 100%;
  min-width: 0;
  min-height: 30px;
  padding: 0 var(--space-2);
  font: inherit;
  font-size: var(--text-sm);
  color: var(--fg);
  background: var(--bg-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.run-input:focus { border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.run-link { color: var(--accent-ink); text-align: left; min-width: 0; overflow-wrap: anywhere; }
.run-link:hover { text-decoration: underline; }
.run-stack summary { color: var(--fg-muted); padding-block: var(--space-1); }
.run-stack summary:hover { color: var(--fg); }
.run-stack label { display: inline-flex; gap: var(--space-1); align-items: center; min-width: 0; }
</style>
