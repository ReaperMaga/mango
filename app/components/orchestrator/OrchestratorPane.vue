<script setup lang="ts">
import { ArrowLeft, Network, TriangleAlert } from 'lucide-vue-next'
import { openExternal } from '~/composables/useBackend'
import { isEnvPath } from '~/utils/envPath'
import { titleOf } from '~/utils/orchestration'
import { parseOrchestratorTab } from '~/utils/orchestratorTabs'
import { runRipeness, runState, runTone } from '~/utils/orchestratorView'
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

/* Time running and relative times move on by themselves. */
const now = useNow(10_000)
const stats = computed(() => {
  void now.value
  return run.value ? orch.statsOf(run.value.id) : null
})
const state = computed(() => (run.value ? runState(run.value, stats.value, !!orch.pausing[run.value.id]) : null))

/** Why it paused or failed, in the person's language (the engine's note). */
const note = computed(() => (run.value ? orch.noteOf(run.value.id) : null))
/** Another computer drives it (a remote project's run, mirrored into the environment): looked at here, not controlled. */
const elsewhere = computed(() => !!run.value && orch.drivenElsewhere(run.value.id))
/** The environment's coordinator drives it (a kind of elsewhere): read only here, but Pause and Stop reach it. */
const inEnvironment = computed(() => !!run.value && orch.drivenByEnvironment(run.value.id))

/* A paused or failed run's settings can change (the store allows it); they open under the header. */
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
  if (run.value) orch.update(run.value.id, { title: (e.target as HTMLInputElement).value })
}
function setUp() {
  viewing.value = null
  orch.enable(projectPath.value)
}

const scroller = ref<HTMLElement | null>(null)
watch(() => run.value?.id, () => scroller.value?.scrollTo({ top: 0 }))
</script>

<template>
  <section ref="scroller" class="orc" :class="{ 'is-active': active }" :aria-label="t('orchestrator.name')">
    <div v-if="run && state" class="orc__col">
      <header class="orc__head">
        <div class="orc__titles">
          <input
            class="orc__title"
            type="text"
            maxlength="200"
            :value="run.title"
            :placeholder="titleOf(run) || t('orchestrator.untitled')"
            :aria-label="t('orchestrator.titleLabel')"
            :readonly="elsewhere"
            spellcheck="false"
            autocomplete="off"
            @change="rename"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
          >
          <p class="orc__state">
            <UiRipenessDot :status="runRipeness(state)" :size="12" />
            <span class="orc__state-text" :class="runTone(state) && `is-${runTone(state)}`">{{ stateText(state) }}</span>
            <span v-if="elsewhere" class="orc__spent orc__elsewhere">{{ inEnvironment ? t('orchestrator.overview.inEnvironment') : t('orchestrator.overview.elsewhere') }}</span>
            <span v-if="run.status !== 'draft' && stats && stats.activeMs >= 1000" class="orc__spent tabular">{{ t('orchestrator.overview.spent', { time: formatDuration(stats.activeMs) }) }}</span>
            <!-- Planning on GitHub, chosen at setup: read-only here, with the run's own issue. -->
            <span v-if="run.tracker && run.status !== 'draft'" class="orc__spent orc__gh">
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
        <OrchestratorControls v-if="!archived && (!elsewhere || inEnvironment)" :run="run" :settings-open="showSettings" @settings="showSettings = !showSettings" />
      </header>

      <div v-if="archived" class="orc__archived" role="note">
        <span>{{ t('orchestrator.history.viewing') }}</span>
        <UiButton v-if="current" size="sm" variant="ghost" @click="viewing = null"><ArrowLeft /> {{ t('orchestrator.history.back') }}</UiButton>
      </div>
      <!-- The last write to GitHub that failed (the engine's words for it): advice, not a failure of the run. -->
      <p v-if="run.tracker?.problem && run.status !== 'draft'" class="orc__tracker-problem" role="status"><TriangleAlert aria-hidden="true" /><span>{{ run.tracker.problem }}</span></p>
      <p v-if="note && run.status !== 'draft'" class="orc__note selectable" :class="{ 'is-failed': run.status === 'failed' }" role="status">{{ note }}</p>

      <!-- A paused or failed run's settings: the setup's own, in place (planning on GitHub only said, as it is fixed). -->
      <section v-if="showSettings && settingsEditable" class="orc__settings" :aria-label="t('orchestrator.setup.settings')">
        <div class="orc__settings-head">
          <h3>{{ t('orchestrator.setup.settings') }}</h3>
          <UiButton size="sm" variant="ghost" @click="showSettings = false">{{ t('common.actions.done') }}</UiButton>
        </div>
        <OrchestratorSettings :run="run" />
      </section>
      <p v-if="takeOver" class="orc__takeover" role="note">{{ t('orchestrator.overview.takeOver') }}</p>
      <OrchestratorSetup v-if="run.status === 'draft'" :key="run.id" :run="run" />
      <OrchestratorOverview v-else :key="run.id" :run="run" :stats="stats" :state="state" :readonly="!!archived || elsewhere" />

      <OrchestratorHistory :project-path="projectPath" :viewing="viewing" @view="id => (viewing = id)" />
    </div>

    <div v-else class="orc__col orc__col--empty">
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
/* The pane scrolls as a whole; its content is a column the views lay out by its width, and pin to its height
   (container `orc`: a size container, as the pane's height comes from the frame, never from its content). */
.orc { flex: 1; min-height: 0; overflow-y: auto; container: orc / size; }
.orc__col { display: grid; gap: var(--space-6); max-width: 1180px; margin: 0 auto; padding: var(--space-5) var(--space-6) var(--space-10); }

.orc__head { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--space-2) var(--space-4); }
/* The title and state keep at least this much; the controls go under them when the pane is narrower. */
.orc__titles { flex: 1 1 340px; min-width: 0; display: grid; gap: 2px; }
.orc__title {
  width: 100%;
  min-width: 0;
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
.orc__title::placeholder { color: var(--fg-muted); }
.orc__title:hover { background: var(--bg-hover); }
.orc__title:focus { outline: none; background: var(--bg-inset); border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.orc__state { display: flex; align-items: center; gap: var(--space-2); margin: 0; min-width: 0; overflow: hidden; font-size: var(--text-sm); }
/* The state's words stay whole; the time and the GitHub line give way first. */
.orc__state-text { flex: none; max-width: 100%; font-weight: 560; color: var(--fg-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.orc__state-text.is-running { color: var(--ripe-running-fg); }
.orc__state-text.is-waiting { color: var(--ripe-waiting-fg); }
.orc__state-text.is-done { color: var(--ripe-done-fg); }
.orc__state-text.is-error { color: var(--ripe-error-fg); }
.orc__spent { color: var(--fg-faint); white-space: nowrap; }
.orc__spent::before { content: '·'; margin-right: var(--space-2); }
.orc__elsewhere { color: var(--fg-muted); white-space: nowrap; }
.orc__settings { display: grid; gap: var(--space-2); max-width: 420px; padding-bottom: var(--space-4); border-bottom: 1px solid var(--line-soft); }
.orc__settings-head { display: flex; align-items: center; justify-content: space-between; }
.orc__settings-head h3 { margin: 0; font-size: var(--text-md); font-weight: 620; color: var(--fg); }
.orc__takeover { margin: calc(var(--space-3) * -1) 0 0; font-size: var(--text-sm); color: var(--fg-muted); }
.orc__gh { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.orc__issue { margin-left: 6px; color: var(--fg-subtle); text-decoration: none; padding: 1px 4px; border-radius: var(--radius-xs); }
.orc__issue:hover { color: var(--accent-ink); background: var(--bg-hover); }
.orc__issue:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 0; }
.orc__tracker-problem { display: flex; gap: 6px; margin: calc(var(--space-3) * -1) 0 0; font-size: var(--text-sm); color: var(--fg-muted); max-width: 90ch; }
/* A warning the work goes on through: secondary text, the waiting grade only on its mark. */
.orc__tracker-problem svg { width: 14px; height: 14px; flex: none; margin-top: 3px; color: var(--ripe-waiting); }

.orc__archived { display: flex; align-items: center; gap: var(--space-3); margin-top: calc(var(--space-3) * -1); font-size: var(--text-sm); color: var(--fg-subtle); }
.orc__note { margin: calc(var(--space-3) * -1) 0 0; padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); font-size: var(--text-sm); color: var(--fg-muted); background: var(--bg-panel); box-shadow: inset 0 0 0 1px var(--line-soft); max-width: 90ch; }
.orc__note.is-failed { color: var(--ripe-error-fg); background: color-mix(in oklch, var(--ripe-error) 10%, transparent); box-shadow: none; }

/* No run: what it is and the way in, a little above the middle, then any earlier runs. */
.orc__col--empty { max-width: 640px; padding-top: 12vh; }
.orc__empty { display: grid; justify-items: start; gap: var(--space-3); }
.orc__empty-icon { width: 22px; height: 22px; stroke-width: 1.75; color: var(--accent-ink); }
.orc__empty-title { margin: 0; font-size: var(--text-xl); font-weight: 620; letter-spacing: -0.015em; color: var(--fg); }
.orc__empty-body { margin: 0 0 var(--space-2); font-size: var(--text-md); line-height: var(--leading-chat); color: var(--fg-muted); max-width: 62ch; }

@container orc (max-width: 620px) {
  .orc__col { padding: var(--space-4) var(--space-4) var(--space-8); }
  .orc__head { flex-direction: column; gap: var(--space-2); }
}
</style>
