<script setup lang="ts">
import { ArrowLeft, ClipboardCheck, FileText, GitCompare, ListTodo } from 'lucide-vue-next'
import type { Orchestration, Phase, ReviewRound } from '~/types/orchestration'
import type { FindingGroup } from '~/utils/reviewFindings'
import { openExternal } from '~/composables/useBackend'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * The selected phase, its tasks, reviews and findings. Everything the agents wrote is untrusted: summaries and reports go through ChatMarkdown, which
 * escapes HTML; titles and details are plain text.
 */
const props = defineProps<{ run: Orchestration; phase: Phase; index: number; rounds: { round: ReviewRound; groups: FindingGroup[] }[] }>()

const { t } = useOrchestratorWords()
const ui = useRunWorkspace()
const view = computed(() => ui.current.view)
// Badges, translations and split panes can all change the selected tab's position.
const tabs = ref<HTMLElement>()
function alignIndicator() {
  const bar = tabs.value
  const active = bar?.querySelector<HTMLElement>('[aria-pressed=true]')
  if (!bar || !active?.offsetWidth) return
  bar.style.setProperty('--tab-x', active.offsetLeft + 'px')
  bar.style.setProperty('--tab-bottom', active.offsetTop + active.offsetHeight + 'px')
  bar.style.setProperty('--tab-width', active.offsetWidth + 'px')
}
watch(view, alignIndicator, { flush: 'post' })
onMounted(() => {
  const bar = tabs.value
  if (!bar) return
  alignIndicator()
  const observer = new ResizeObserver(alignIndicator)
  observer.observe(bar)
  bar.querySelectorAll('button').forEach(button => observer.observe(button))
  onBeforeUnmount(() => observer.disconnect())
})
const held = computed(() => props.run.decisions?.find(d => d.phase === props.phase.id && d.status === 'pending'))
const resultLabel = computed(() => t('orchestrator.overview.phaseResults', { n: props.index + 1 }))
const groups = computed(() => props.rounds.flatMap(r => r.groups))
const incomplete = computed(() => props.rounds.some(({ round }) => round.reviews.some(v => v.verdict === 'incomplete')))
const openCount = computed(() => groups.value.filter(f => f.status === 'open').length)
const tasks = computed(() => props.phase.tasks ?? [])
const longGoal = computed(() => props.phase.goal.length > 320 || props.phase.goal.split('\n').length > 4)
/** The phase's issue opens in the system browser (only an https link to it). */
function openIssue() {
  const url = props.phase.issue?.url
  if (url && /^https:\/\//i.test(url)) openExternal(url).catch(() => {})
}

</script>

<template>
  <article class="ph">
    <div class="ph__head">
      <UiIconButton class="ph__back" size="sm" :label="t('runUI.back')" :disabled="!ui.history.length" @click="ui.back"><ArrowLeft /></UiIconButton>
      <h3 class="ph__title selectable">{{ phase.title }}</h3>
      <a
        v-if="phase.issue"
        class="ph__issue tabular"
        :href="phase.issue.url"
        :title="t('orchestrator.overview.issue', { n: phase.issue.number })"
        @click.prevent="openIssue"
      >#{{ phase.issue.number }}</a>

      <span class="ph__position tabular">{{ t('orchestrator.overview.position', { n: index + 1, total: run.phases.length }) }}</span>
    </div>
    <div v-if="incomplete || phase.added || openCount || phase.rounds.length" class="ph__meta">
      <span v-if="phase.added">{{ t('orchestrator.overview.added') }}</span>
      <span v-if="phase.rounds.length">{{ t('orchestrator.overview.rounds', phase.rounds.length) }}</span>
      <span v-if="openCount" class="is-waiting">{{ t('orchestrator.overview.open', { n: openCount }) }}</span>
      <span v-if="incomplete" class="is-waiting">{{ t('orchestrator.overview.incompleteReview') }}</span>
    </div>
    <div class="ph__body">
      <p v-if="phase.skipped" class="ph__skipped">{{ t('orchestrator.overview.skippedNote') }}</p>
      <OrchestratorDisclosure v-if="longGoal" heading="h4">
        <template #label><span class="ph__sub">{{ t('orchestrator.overview.goal') }}</span></template>
        <p class="ph__goal">{{ phase.goal }}</p>
      </OrchestratorDisclosure>
      <p v-else-if="phase.goal" class="ph__goal selectable">{{ phase.goal }}</p>

      <!-- What people with write access wrote on the phase's issue: untrusted, as everything from outside. -->
      <OrchestratorDisclosure v-if="phase.notes" heading="h4" class="ph__section">
        <template #label><span class="ph__sub">{{ t('orchestrator.overview.notes') }}</span></template>
        <ChatMarkdown class="ph__md" :text="phase.notes" />
      </OrchestratorDisclosure>

      <nav ref="tabs" class="tabs">
        <button v-for="tab in [
          { id: 'tasks', label: t('orchestrator.overview.tasks'), icon: ListTodo, count: tasks.length },
          { id: 'results', label: t('orchestrator.overview.results'), icon: FileText, count: 0 },
          { id: 'reviews', label: t('runUI.reviews'), icon: ClipboardCheck, count: openCount },
          { id: 'changes', label: t('runUI.changes'), icon: GitCompare, count: phase.changes?.files.length },
        ] as const" :key="tab.id" type="button" :aria-pressed="view === tab.id"
          @click="view !== tab.id && ui.go({ view: tab.id, phase: phase.id }, { stayInPlace: true })">
          <component :is="tab.icon" :size="14" /> {{ tab.label }} <span v-if="tab.count">{{ tab.count }}</span>
        </button>
      </nav>
      <div v-if="held" class="run-row hold">
        <span class="run-grow selectable">{{ held.question }}</span>
        <UiButton size="sm" @click="showDecisionInbox(run.id)">{{ t('runUI.decide') }}</UiButton>
      </div>
      <Transition name="run-swap">
        <OrchestratorTasks v-if="view === 'tasks'" :run="run" :phase="phase" />
        <OrchestratorPhaseResults v-else-if="view === 'results'" :label="resultLabel" :phase="phase"
          :deferred="groups.filter(f => f.status === 'deferred')" :run="run" active />
        <OrchestratorChanges v-else-if="view === 'changes'" :phase="phase" :run="run" />
        <OrchestratorFindings v-else :run="run" :phase="phase" :rounds="rounds" />
      </Transition>
    </div>
  </article>
</template>

<style scoped>
.ph { container: phase / inline-size; }
.ph__head, .ph__meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.ph__title { flex: 1 1 160px; min-width: 0; margin: 0; font-size: var(--text-xl); font-weight: 620; line-height: var(--leading-tight); overflow-wrap: anywhere; }
.ph__position, .ph__meta { color: var(--fg-subtle); font-size: var(--text-sm); }
.ph__meta { margin-top: var(--space-2); }
/* The phase's issue: a quiet number that opens it on GitHub. */
.ph__issue { font-size: var(--text-xs); color: var(--fg-subtle); text-decoration: none; padding: 1px 4px; border-radius: var(--radius-xs); }
.ph__issue:hover { color: var(--accent-ink); background: var(--bg-hover); }
.ph__issue:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 0; }
.is-waiting { color: var(--ripe-waiting-fg); }

.ph__body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-3); }
.ph__body { padding-top: var(--space-2); }
.ph__skipped { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); }
.ph__goal { margin: 0; font-size: var(--text-md); color: var(--fg-muted); line-height: var(--leading-chat); max-width: 75ch; overflow-wrap: anywhere; white-space: pre-line; }
.ph__section { margin-top: var(--space-2); }
.ph__sub { margin: 0; font-size: var(--text-md); font-weight: 600; color: var(--fg-muted); }
.ph__md { font-size: var(--text-md); max-width: 75ch; }
.ph__md :deep(p) { margin: 0 0 var(--space-1); }

.tabs { position: relative; display: flex; flex-wrap: wrap; border-bottom: 1px solid var(--line); gap: var(--space-1); }
.tabs::after {
  content: '';
  position: absolute;
  pointer-events: none;
  left: 0;
  top: -2px;
  height: 2px;
  width: var(--tab-width);
  transform: translate(var(--tab-x), var(--tab-bottom));
  background: var(--accent-ink);
  transition: transform var(--dur-med) var(--ease-out), width var(--dur-med) var(--ease-out);
}
.tabs button { display: inline-flex; gap: 6px; align-items: center; padding: var(--space-2); color: var(--fg-muted); font-weight: 540; font-size: var(--text-sm); border-bottom: 2px solid transparent; }
.tabs button:hover { background: var(--bg-hover); }
.tabs button:active { background: var(--bg-active); }
.tabs button[aria-pressed=true] { color: var(--accent-ink); }
.tabs button span { background: var(--bg-active); font-size: var(--text-xs); padding: 0 var(--space-1); border-radius: var(--radius-xs); }
@container phase (max-width: 490px) {
  .ph__head { row-gap: var(--space-1); align-items: baseline; }
  .ph__title { font-size: var(--text-lg); flex-basis: auto; }
  .ph__issue { padding-inline: 0; }
  .tabs { gap: 0; }
  .tabs button { padding: var(--space-2) var(--space-1); gap: var(--space-1); }
  .tabs button svg { display: none; }
}
@container phase (max-width: 375px) {
  .tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-1); border: 0; }
  .tabs::after { display: none; }
  .tabs button { border: 0; border-radius: var(--radius-sm); padding: var(--space-1); justify-content: center; }
  .tabs button[aria-pressed=true] { background: var(--accent-soft); }
  .tabs button svg { display: block; flex: none; }
}
.hold { padding: var(--space-2) var(--space-3); background: color-mix(in oklab, var(--ripe-waiting) 7%, transparent); border-radius: var(--radius-md); font-size: var(--text-sm); overflow-wrap: anywhere; }
</style>
