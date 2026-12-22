<script setup lang="ts">
import { Activity, ArrowLeft, CircleMinus, Columns2, Images, ListTodo, ListTree, MessageSquarePlus, PanelsTopLeft, ChartNoAxesColumn, Check, ChevronDown, ChevronRight, TriangleAlert, Users, Workflow } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import type { OrchestrationStats } from '~/utils/orchestration'
import { shouldShowPendingPlan } from '~/utils/runGraphNavigation'
import { graphTitle } from '~/utils/runGraph'
import { findingCounts, groupFindings } from '~/utils/reviewFindings'
import type { OutcomeItem, RunState } from '~/utils/orchestratorView'
import { formatCost, phaseState, reviewLimitPhase, recoveryAdvice, runOutcomeView, selectedPhaseIndex } from '~/utils/orchestratorView'
import { criteriaPassed } from '~/utils/criterionEvidence'
import { canRecheck, leadOf } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { formatTokens } from '~/agents/context'
import { formatDuration } from '~/utils/time'
import { captureGroups, reportTasks } from '~/utils/runWorkspace'
import { taskComplete } from '~/utils/runTasks'
import { useThreads } from '~/stores/threads'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A run under way or over: where it is (the meter and what happens now), the final summary, the phases,
 * and beside them the team with each persona's work, the numbers, and the log, newest first.
 */
const props = defineProps<{ run: Orchestration; stats: OrchestrationStats | null; state: RunState; readonly?: boolean }>()

const threads = useThreads()
const orch = useOrchestrator()
const checking = ref(false)
const offerRecheck = computed(() => editable.value && canRecheck(props.run))
async function recheck() {
  if (checking.value || !offerRecheck.value) return
  checking.value = true
  try { await orch.resume(props.run.id, true) } finally { checking.value = false }
}
const { t, personaName, jobText } = useOrchestratorWords()

const running = computed(() => props.run.status === 'running')
const job = computed(() => props.stats && props.run.status !== 'done' &&
  !(props.stats.job.kind === 'hold' && (props.run.outcome?.kind === 'incomplete' || reviewLimitPhase(props.run))) ? jobText(props.run, props.stats.job) : null)
const editable = computed(() => !props.readonly && (props.run.status === 'paused' || props.run.status === 'failed'))

const usage = ref(false)
const team = ref(false)
const editing = ref<string | null>(null)
const persona = (id: string) => props.run.personas.find(p => p.id === id)
const editor = computed(() => editable.value && editing.value ? persona(editing.value) : null)
function openChat(id: string) {
  team.value = false
  threads.show(id)
}
function edit(id: string) {
  team.value = false
  editing.value = id
}
watch(editable, () => { editing.value = null })

/* ---------- outcome ---------- */
/** Why a resting run is not simply done, what is left, accepted and unverified, each apart (null while it runs or
 * when the record proves it complete). A remaining completion check needs separate consent. */
const outcome = computed(() => runOutcomeView(props.run, props.stats?.job ?? null))
const outcomeShown = computed(() => {
  const v = outcome.value
  return !!v && (v.checkOnResume || v.reasons.length > 0 || v.outstanding.length + v.exceptions.length + v.unverified.length > 0 || !!recovery.value)
})
const outcomeTone = computed(() => {
  const r = outcome.value?.result
  return r === 'failed' ? 'error' : r === 'exceptions' || r === 'incomplete' || r === 'unverified' ? 'warning' : ''
})
/** One piece of advice from the saved record (`recoveryAdvice`), whatever the displayed state: an interrupted or stopped
 * run whose completion gate is incomplete still asks for the follow-up, and Resume is never advised while it would hold. */
const recovery = computed(() => {
  if (props.readonly) return ''
  switch (recoveryAdvice(props.run, props.stats?.job ?? null, outcome.value)) {
    case 'followUp': return offerRecheck.value ? t('runUI.recheckHint') : t('runUI.reviseHint')
    case 'queuedHeld': return t('runUI.queuedHeld')
    case 'queued': return t('runUI.followUpQueued')
    case 'mandatoryCap': return t('runUI.mandatoryCap')
    case 'reviewCap': return t('runUI.reviewCap')
    case 'reviewLimit': return t('runUI.reviewLimitHint')
    case 'check': return t('runUI.checkQuota', { lead: personaName(leadOf(props.run)) })
    case 'resume': return t('runUI.resumeHint')
    case 'ended': return t('runUI.endedHint')
    default: return ''
  }
})
function itemText(item: OutcomeItem): string {
  switch (item.kind) {
    case 'phase': return t('orchestrator.overview.phaseState.' + item.state)
    case 'tasks': return t('runUI.itemTasks', { n: item.n ?? 0 })
    case 'integration': return item.n ? t('runUI.itemIntegration', { n: item.n }) : t('runUI.itemIntegrating')
    case 'skipped': return t('runUI.itemSkipped')
    case 'accepted': return item.text ?? t('runUI.exception')
    case 'criterion': return `${t('runUI.' + item.state)}: ${item.text ?? ''}`
    case 'finding': return t('runUI.itemFindings', { n: item.n ?? 0 })
    case 'review': return t('runUI.itemReviews', { n: item.n ?? 0 })
  }
}
const outcomeLists = computed(() => {
  const v = outcome.value
  if (!v) return []
  return [
    { id: 'outstanding', icon: ListTodo, title: t('runUI.outstandingTitle'), items: v.outstanding, more: v.more.outstanding, tone: '' },
    { id: 'exceptions', icon: TriangleAlert, title: t('runUI.exceptionsTitle'), items: v.exceptions, more: v.more.exceptions, tone: 'run-warning' },
    { id: 'unverified', icon: CircleMinus, title: t('runUI.unverifiedTitle'), items: v.unverified, more: v.more.unverified, tone: '' },
  ].filter(l => l.items.length)
})

/** An outcome link opens the phase's results and brings them into view with focus: they sit below the outcome panel,
 * which a short window would otherwise keep in view instead. */
function openResults(phase: string) {
  ui.go({ view: 'results', phase })
  // After `go`'s own reset of the scroll and focus (queued first).
  nextTick(() => {
    const el = ui.scroll?.querySelector<HTMLElement>(`[data-results="${CSS.escape(phase)}"]`)
    if (!el) return
    el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    el.focus({ preventScroll: true })
  })
}

function personaLine(s: OrchestrationStats['personas'][number]) {
  if (!s.chat || !threads.byId(s.chat)) return t('orchestrator.overview.noChat')
  const parts = [t('orchestrator.overview.turns', s.turns)]
  if (s.tokensIn || s.tokensOut) parts.push(t('orchestrator.overview.tokens', { n: formatTokens(s.tokensIn + s.tokensOut) }))
  const cost = formatCost(s.costUsd)
  if (cost) parts.push(cost)
  if (s.role === 'reviewer') parts.push(t('orchestrator.overview.findingsRaised', s.findings))
  return parts.join(' · ')
}

/* ---------- numbers ---------- */
const phases = computed(() => props.run.phases.map((phase, index) => ({
  index, phase, done: phase.tasks?.filter(taskComplete).length ?? 0,
  rounds: phase.rounds.map(round => ({ round, groups: groupFindings(round) })),
})))
const counts = computed(() => findingCounts(phases.value.flatMap(p => p.rounds.flatMap(r => r.groups))))
const navigationPhases = computed(() => phases.value.map(({ phase, index, done }) => ({
  index, phase, done, label: view.value === 'graph' ? graphTitle(phase.title) : phase.title,
})))
const phaseChoices = computed(() => navigationPhases.value.map(({ index, phase, label }) => ({
  value: index, label: `${index + 1} · ${label}`,
  aside: t(`orchestrator.overview.phaseState.${phaseState(phase)}`),
})))
const numbers = computed(() => {
  const s = props.stats
  if (!s) return []
  return [
    { label: t('orchestrator.overview.time'), value: formatDuration(s.activeMs) },
    { label: t('orchestrator.overview.agentTime'), value: formatDuration(s.busyMs) },
    { label: t('orchestrator.overview.turnsLabel'), value: String(s.turns) },
    { label: t('orchestrator.overview.tokensIn'), value: formatTokens(s.tokensIn) },
    { label: t('orchestrator.overview.tokensOut'), value: formatTokens(s.tokensOut) },
    { label: t('orchestrator.overview.cost'), value: formatCost(s.costUsd) ?? t('orchestrator.overview.notReported'), quiet: s.costUsd === null },
    { label: t('orchestrator.overview.tasksLabel'), value: t('orchestrator.overview.tasksValue', { done: s.tasks.done, total: s.tasks.total }), note: s.tasks.failed ? t('orchestrator.overview.failedCount', { n: s.tasks.failed }) : '' },
    { label: t('orchestrator.overview.roundsLabel'), value: String(s.rounds) },
    { label: [t('orchestrator.overview.uniqueFindings', counts.value.issues), t('orchestrator.overview.reportCount', counts.value.reports)].join(' · '),
      value: t('orchestrator.overview.findingsValue', counts.value), wide: true },
  ]
})

// Follow the live phase until the person selects another. A revised plan can reorder or drop it.
const ui = useRunWorkspace()
const view = computed(() => ui.current.view)
const selected = computed(() => phases.value[selectedPhaseIndex(props.run.phases, props.stats?.phase ?? null, ui.current.phase ?? null)])
const others = computed(() => phases.value.filter(p => p.phase.status === 'done' && !p.phase.skipped && p !== selected.value))
const nav = ref<HTMLElement | null>(null)
const count = computed(() => captureGroups(ui.shots).length + props.run.phases.reduce((n, p) =>
  n + reportTasks(p).length + (p.evidence?.filter(e => e.file?.kind !== 'image').length ?? 0), 0))
const actions = computed(() => [
  { id: 'overview', icon: PanelsTopLeft },
  { id: 'graph', icon: Workflow },
  { id: 'plan', icon: ListTree },
  { id: 'artifacts', icon: Images, count: count.value },
  { id: 'activity', icon: Activity },
  ...(props.run.format === 2 ? [{ id: 'review' as const, icon: MessageSquarePlus, count: ui.drafts.length }] : []),
] as const)
const currentAction = computed(() => actions.value.find(a => a.id === view.value))
const menuLabel = computed(() => t('runUI.' + (currentAction.value?.id ?? 'overview')))
function navigate(id: typeof actions.value[number]['id']) {
  if (id === 'review') ui.dialog = 'review'
  else if (id !== view.value) ui.go({ view: id, phase: selected.value?.phase.id })
}
function select(index: number) {
  ui.go({ view: 'tasks', phase: phases.value[index]?.phase.id })
}
watch(() => props.run.decisions?.find(d => d.kind === 'plan' && d.status === 'pending')?.id, id => {
  if (shouldShowPendingPlan(id, ui.current)) ui.current = { view: 'plan' }
}, { immediate: true })
watch(() => selected.value?.phase.id, revealSelection, { flush: 'post' })
const asideWidth = ref(360)
const resizing = ref(false)
const clamp = (width: number) => Math.max(300, Math.min(640, width))
function resize(e: PointerEvent) {
  const grip = e.currentTarget as HTMLElement
  const start = grip.parentElement!.getBoundingClientRect().width
  grip.setPointerCapture(e.pointerId)
  resizing.value = true
  grip.onpointermove = move => { asideWidth.value = clamp(start + e.clientX - move.clientX) }
  grip.onlostpointercapture = () => {
    resizing.value = false
    grip.onpointermove = null
    grip.onlostpointercapture = null
  }
}
function revealSelection() {
  const list = nav.value
  const row = list?.querySelector<HTMLElement>('[aria-pressed="true"]')
  if (!list || !row) return
  const distance = row.getBoundingClientRect().top - list.getBoundingClientRect().top
  if (distance < 0) list.scrollTop += distance
  else if (distance + row.offsetHeight > list.clientHeight) list.scrollTop += distance + row.offsetHeight - list.clientHeight
}
onMounted(revealSelection)

function move(e: KeyboardEvent, index: number) {
  const next = index + (e.key === 'ArrowDown' ? 1 : -1)
  if (!phases.value[next]) return
  select(next)
  nextTick(() => nav.value?.querySelectorAll('button')[next]?.focus())
}
</script>

<template>
  <div class="ov" :class="{ 'ov--asking': ui.ask, 'ov--resizing': resizing, 'ov--graph': view === 'graph' }" :style="{ '--ask-size': asideWidth + 'px' }">
    <nav class="ov__nav island" :aria-label="t('orchestrator.overview.phases')">
      <div class="ov__progress">
        <h3>{{ t('orchestrator.overview.phases') }}</h3>
        <span v-if="phases.length" class="tabular">{{ t('orchestrator.overview.completed', { done: stats?.phasesDone ?? 0, total: phases.length }) }}</span>
      </div>
      <OrchestratorMeter class="ov__meter" :run="run" :stats="stats" :state="state" :max-segments="20" />
      <ol ref="nav" class="steps" role="list">
        <li v-for="{ phase, index, done, label } in navigationPhases" :key="phase.id">
          <button
            type="button"
            class="step"
            :class="{ 'is-done': phaseState(phase) === 'done', 'is-current': index === stats?.phase }"
            :aria-pressed="!currentAction && selected?.phase.id === phase.id"
            :title="label"
            @click="select(index)"
            @keydown.down.prevent="move($event, index)"
            @keydown.up.prevent="move($event, index)"
          >
            <span class="step__mark tabular"><Check v-if="phaseState(phase) === 'done'" aria-hidden="true" /><template v-else>{{ index + 1 }}</template></span>
            <span class="step__info">
              <span class="step__title">{{ label }}</span>
              <span class="step__meta">
                {{ t(`orchestrator.overview.phaseState.${phaseState(phase)}`) }}
                <template v-if="phase.tasks?.length"> · {{ t('orchestrator.overview.tasksValue', { done, total: phase.tasks.length }) }}</template>
              </span>
            </span>
            <ChevronRight v-if="!currentAction && selected?.phase.id === phase.id" class="step__caret" aria-hidden="true" />
          </button>
        </li>
      </ol>
      <OrchestratorSelect v-if="phases.length" class="ov__pick" :model-value="currentAction ? undefined : selected?.index"
        :label="t('orchestrator.overview.phases')" :options="phaseChoices" @update:model-value="select" />
      <div class="ov__links">
        <button v-for="link in actions" :key="link.id" type="button" class="step" :aria-pressed="view === link.id" @click="navigate(link.id)">
          <component :is="link.icon" :size="14" />
          <span class="run-grow">{{ t('runUI.' + link.id) }}</span>
          <span v-if="'count' in link" class="run-muted tabular">{{ link.count }}</span>
        </button>
      </div>
      <UiMenu class="ov__more" :label="menuLabel" :items="actions.map(l => ({ label: t('runUI.' + l.id), icon: l.icon, checked: l.id === view, onSelect: () => navigate(l.id) }))">
        <template #default="{ toggle }">
          <UiButton class="ov__more" size="sm" :title="menuLabel" :aria-label="menuLabel" @click="toggle">
            <component :is="currentAction?.icon ?? PanelsTopLeft" /><span>{{ menuLabel }}</span><ChevronDown />
          </UiButton>
        </template>
      </UiMenu>
      <UiButton class="ov__compact" size="sm" :title="t('orchestrator.overview.teamActivity')" :aria-label="t('orchestrator.overview.teamActivity')" @click="team = true"><Users /><span>{{ t('orchestrator.overview.teamActivity') }}</span></UiButton>
      <div class="ov__usage">
        <button type="button" class="ov__usage-button" :aria-label="t('orchestrator.overview.numbers')" :title="t('orchestrator.overview.numbers')" @click="usage = true">
          <span>{{ t('orchestrator.overview.numbers') }}</span>
          <ChartNoAxesColumn aria-hidden="true" />
        </button>
        <dl v-if="stats" class="ov__quick tabular">
          <dt>{{ t('orchestrator.overview.turnsLabel') }}</dt><dd>{{ stats.turns }}</dd>
          <dt>{{ t('orchestrator.overview.tokensIn') }}</dt><dd>{{ formatTokens(stats.tokensIn) }}</dd>
          <dt>{{ t('orchestrator.overview.tokensOut') }}</dt><dd>{{ formatTokens(stats.tokensOut) }}</dd>
          <dt>{{ t('orchestrator.overview.cost') }}</dt><dd>{{ formatCost(stats.costUsd) ?? t('orchestrator.overview.notReported') }}</dd>
        </dl>
      </div>
    </nav>

    <div :ref="el => ui.scroll = el as HTMLElement" class="ov__detail island" tabindex="-1">
      <UiButton v-if="ui.history.length && (currentAction || !selected)" class="ov__back" size="sm" variant="ghost" @click="ui.back"><ArrowLeft /> {{ t('runUI.back') }}</UiButton>
      <section v-if="outcomeShown && outcome && (!currentAction || view === 'overview')" class="ov__outcome" :class="outcomeTone && `is-${outcomeTone}`" :aria-label="t('runUI.outcome')">
        <h3 class="ov__outcome-title">{{ t('runUI.outcome') }} · {{ t('orchestrator.state.' + (outcome.result === 'complete' ? 'done' : outcome.result)) }}</h3>
        <ul v-if="outcome.reasons.length" class="ov__reasons" role="list">
          <li v-for="r in outcome.reasons" :key="r">{{ t(`runUI.why_${r}`) }}</li>
        </ul>
        <p v-if="outcome.detail" class="ov__outcome-detail selectable">{{ outcome.detail }}</p>
        <div v-for="list in outcomeLists" :key="list.id" class="ov__outcome-list">
          <h4><component :is="list.icon" :size="14" :class="list.tone" aria-hidden="true" />{{ list.title }}</h4>
          <ul role="list">
            <li v-for="(item, i) in list.items" :key="item.phase + item.kind + i">
              <button type="button" class="run-link" @click="openResults(item.phase)">{{ item.title }}</button>
              <span class="selectable">{{ itemText(item) }}</span>
            </li>
            <li v-if="list.more" class="run-muted">{{ t('runUI.moreItems', { n: list.more }) }}</li>
          </ul>
        </div>
        <p v-if="recovery" :id="'recovery-' + run.id" class="ov__recovery" role="note">{{ recovery }}</p>
        <div v-if="offerRecheck">
          <UiButton size="sm" :aria-describedby="'recovery-' + run.id" :loading="checking" @click="recheck">{{ t('runUI.recheckGoal') }}</UiButton>
        </div>
      </section>
      <OrchestratorDisclosure v-if="!currentAction && run.summary" heading="h3" class="ov__summary" :default-open="!ui.current.phase && run.status === 'done'">
        <template #label>{{ t('orchestrator.overview.summary') }}</template>
        <ChatMarkdown class="ov__md selectable" :text="run.summary" />
      </OrchestratorDisclosure>
      <Transition name="run-swap">
        <OrchestratorGraph v-if="view === 'graph'" :run="run" />
        <OrchestratorPlan v-else-if="view === 'plan'" :run="run" />
        <OrchestratorArtifacts v-else-if="view === 'artifacts'" :run="run" />
        <OrchestratorRunTeam v-else-if="view === 'activity'" :run="run" :stats="stats" :editable="false" log-only />
        <section v-else-if="view === 'overview'" class="run-stack">
          <h3>{{ t('runUI.overview') }}</h3>
          <div v-if="stats" class="run-row">
            <span>{{ t('orchestrator.overview.tasks') }} · {{ t('orchestrator.overview.tasksValue', stats.tasks) }}</span>
            <span>{{ t('orchestrator.overview.rounds', stats.rounds) }}</span>
            <UiButton size="sm" @click="showDecisionInbox(run.id)">{{ t('runUI.needs') }} {{ (run.decisions?.filter(d => d.status === 'pending').length ?? 0) + teamPrompts(run).length }}</UiButton>
          </div>
          <div v-for="{ phase, index } in phases" :key="phase.id" class="run-row run-section ov__phase">
            <button type="button" class="run-link run-grow" @click="select(index)">{{ phase.title }}</button>
            <span>{{ t('orchestrator.overview.phaseState.' + phaseState(phase)) }}</span>
            <UiButton size="sm" @click="ui.go({ view: 'results', phase: phase.id })">
              <template v-if="phase.criteria?.length">{{ t('runUI.checks') }} {{ criteriaPassed(phase).passed }}/{{ phase.criteria.length }}</template>
              <template v-else>{{ t('orchestrator.overview.results') }}</template>
            </UiButton>
          </div>
          <ChatMarkdown v-if="run.summary" class="selectable" :text="run.summary" />
          <details v-for="d in run.decisions?.filter(d => d.status === 'answered')" :key="d.id" :data-decision="d.id">
            <summary>{{ d.question }} · <template v-if="d.auto">{{ t('runUI.decidedByMango') }} · </template>{{ new Date(d.answeredAt ?? d.at).toLocaleString() }}</summary>
            <p class="run-note selectable">{{ d.answer || t('runUI.sign') }}</p>
            <ChatAttachmentList v-if="d.attachments?.length" :attachments="d.attachments" />
          </details>
        </section>
        <OrchestratorPhase v-else-if="selected" :key="selected.phase.id" :run="run" :phase="selected.phase" :rounds="selected.rounds" :index="selected.index" />
        <p v-else>{{ t('orchestrator.overview.notPlanned') }}</p>
      </Transition>
      <section v-if="view === 'results' && others.length" class="ov__compare">
        <h3 v-if="others.length > 1"><Columns2 :size="15" /> {{ t('orchestrator.overview.compare') }}</h3>
        <OrchestratorDisclosure v-for="{ phase, index, rounds } in others" :key="phase.id" class="ov__other">
          <template #label>
            <template v-if="others.length === 1"><Columns2 :size="15" /><strong>{{ t('orchestrator.overview.compare') }}</strong></template>
            <span class="ov__other-title">{{ phase.title }}</span>
          </template>
          <OrchestratorPhaseResults
            :label="t('orchestrator.overview.phaseResults', { n: index + 1 })"
            :phase="phase"
            :run="run"
            :deferred="rounds.flatMap(r => r.groups).filter(f => f.status === 'deferred')"
          />
        </OrchestratorDisclosure>
      </section>
      <p v-if="view !== 'graph' && job" class="ov__job"><b>{{ running ? t('orchestrator.overview.now') : t('orchestrator.overview.next') }}</b> {{ job }}</p>
    </div>

    <aside class="ov__side island">
      <button v-if="ui.ask" class="ov__grip" type="button" :aria-label="t('runUI.resize')" @pointerdown="resize" @dblclick="asideWidth = 360" @keydown.left.prevent="asideWidth = clamp(asideWidth + 24)" @keydown.right.prevent="asideWidth = clamp(asideWidth - 24)" />
      <Transition name="run-side">
        <OrchestratorAsk v-show="ui.ask" :run="run" :phase="selected?.phase.id" />
      </Transition>
      <Transition name="run-side">
        <OrchestratorRunTeam v-show="!ui.ask" :run="run" :stats="stats" :editable="editable" @chat="openChat" @edit="edit" />
      </Transition>
    </aside>
    <OrchestratorFeedback :run="run" :phase="selected?.phase.id" />
    <UiDialog :open="team" :title="t('orchestrator.overview.teamActivity')" @close="team = false">
      <OrchestratorRunTeam :run="run" :stats="stats" :editable="editable" @chat="openChat" @edit="edit" />
    </UiDialog>
    <UiDialog :open="!!editor" :title="t('orchestrator.setup.edit', { name: personaName(editor ?? undefined) })" :width="600" @close="editing = null">
      <OrchestratorPersonaEditor v-if="editor" :run="run" :persona="editor" @done="editing = null" />
    </UiDialog>
    <UiDialog :open="usage" :title="t('orchestrator.overview.numbers')" :width="540" @close="usage = false">
      <dl class="ov__dl">
        <div v-for="n in numbers" :key="n.label" class="ov__num" :class="{ 'is-wide': n.wide }">
          <dt>{{ n.label }}</dt>
          <dd class="tabular" :class="{ 'is-quiet': n.quiet }">{{ n.value }}<span v-if="n.note" class="ov__num-note"> · {{ n.note }}</span></dd>
        </div>
        <div v-for="s in stats?.personas" :key="s.id" class="ov__num is-wide">
          <dt>{{ personaName(persona(s.id)) }}</dt>
          <dd class="tabular">{{ personaLine(s) }}</dd>
        </div>
      </dl>
    </UiDialog>
  </div>
</template>

<style scoped>
.ov {
  flex: 1;
  min-height: 168px;
  display: grid;
  grid-template-columns: clamp(212px, 21%, 320px) minmax(0, 1fr) clamp(236px, 24%, 380px);
  grid-template-rows: minmax(0, 1fr);
  gap: var(--island-gap);
}
.ov__nav, .ov__side { padding: var(--orc-pad) var(--space-4); overflow: auto; }
.ov__detail { padding: var(--orc-pad); overflow: auto; }
.ov__phase .run-link { flex-basis: 170px; }
.ov__phase .btn { margin-left: auto; }
.ov__phase span { font-size: var(--text-xs); color: var(--fg-subtle); }
.ov__nav { display: flex; flex-direction: column; gap: var(--space-3); }
.ov__nav > :not(.steps) { flex-shrink: 0; }
.ov__progress, .ov__usage-button { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-1); }
h3, .ov__summary, .ov__usage-button { margin: 0; font-size: var(--text-lg); color: var(--fg); font-weight: 620; }
.ov__progress span, .ov__job { font-size: var(--text-sm); color: var(--fg-subtle); }
.ov__job { margin: var(--space-4) 0 0; overflow-wrap: anywhere; }
.ov__job b { color: var(--fg-muted); }
.ov__summary { margin-bottom: var(--space-4); }
.ov__outcome {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-2);
  margin-bottom: var(--space-4);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--line-soft);
  background: var(--bg-panel);
  font-size: var(--text-sm);
  max-width: 90ch;
}
.ov__outcome.is-warning { border-color: color-mix(in oklch, var(--ripe-waiting) 45%, var(--line-soft)); }
.ov__outcome.is-error { border-color: color-mix(in oklch, var(--ripe-error) 45%, var(--line-soft)); }
.ov__outcome .ov__outcome-title { font-size: var(--text-md); }
.ov__outcome.is-warning .ov__outcome-title { color: var(--ripe-waiting-fg); }
.ov__outcome.is-error .ov__outcome-title { color: var(--ripe-error-fg); }
.ov__outcome ul { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--space-1); }
.ov__reasons li { color: var(--fg-muted); }
.ov__outcome-detail { margin: 0; color: var(--fg-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
.ov__outcome-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-1); }
.ov__outcome-list h4 { display: flex; align-items: center; gap: var(--space-1); margin: 0; font-size: var(--text-xs); font-weight: 600; color: var(--fg-subtle); }
.ov__outcome-list li { display: flex; flex-wrap: wrap; gap: 0 var(--space-2); min-width: 0; color: var(--fg-muted); }
/* Long paths, commands and unbroken criteria wrap anywhere instead of widening the pane. */
.ov__outcome-list li > * { min-width: 0; max-width: 100%; overflow-wrap: anywhere; word-break: break-word; }
.ov__outcome-list li > .run-link { font-weight: 520; }
.ov__outcome, .ov__outcome-list, .ov__reasons li, .ov__recovery { min-width: 0; overflow-wrap: anywhere; }
.ov__recovery { margin: 0; color: var(--fg-muted); }
.ov__md { font-size: var(--text-md); font-weight: 400; max-width: 75ch; }
.ov__compare { margin-top: var(--space-5); padding-top: var(--space-2); border-top: 1px solid var(--line); font-size: var(--text-sm); }
.ov__compare h3 { display: flex; align-items: center; gap: var(--space-2); padding-block: var(--space-2); font-size: var(--text-md); }
.ov__compare svg { flex: none; color: var(--fg-muted); }
.ov__other > :deep(.disclosure__head .disclosure__row) { min-height: 34px; padding-inline: var(--space-1); }
.ov__other > :deep(.disclosure__head .disclosure__caret) { order: 1; }
.ov__other-title { flex: 1; min-width: 0; color: var(--fg-muted); }
.ov__other strong { font-weight: 560; }
.ov__other strong + span { text-align: right; }
.ov__compare + .ov__job { margin-top: var(--space-2); border-top: 1px solid var(--line-soft); padding-top: var(--space-3); }
.steps { list-style: none; margin: 0; padding: 0; flex: 0 1 auto; min-height: 100px; overflow: auto; scrollbar-width: thin; }
.step {
  width: 100%;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-2);
  border-radius: var(--radius-md);
  text-align: left;
  color: var(--fg-muted);
}
.step:hover, .ov__usage-button:hover { background: var(--bg-hover); }
.step:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.step:active, .ov__usage-button:active { background: var(--bg-active); }
.step[aria-pressed=true] { background: var(--bg-active); color: var(--fg); }
.step.is-current[aria-pressed=true] { background: var(--accent-soft); color: var(--accent-ink); }
.step__mark {
  display: grid;
  place-items: center;
  position: relative;
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--line-strong);
  font-size: var(--text-sm);
  font-weight: 560;
}
.steps li:not(:last-child) .step__mark::after {
  content: '';
  position: absolute;
  width: 1px;
  top: calc(100% + var(--space-1));
  height: 31px;
  background: var(--line);
}
.step.is-done .step__mark { color: var(--ripe-done-fg); background: color-mix(in oklab, var(--ripe-done) 14%, transparent); border-color: transparent; }
.step.is-current .step__mark { background: var(--paint-accent); color: var(--accent-fg); border-color: transparent; }
.step__mark svg, .step__caret { width: 14px; height: 14px; flex: none; }
.step__info { display: grid; flex: 1; min-width: 0; gap: 2px; }
.step__title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 560; }
.step__meta { font-size: var(--text-xs); color: var(--fg-subtle); }
.is-current .step__meta { color: var(--accent-ink); }
.ov__usage { margin-top: auto; border-top: 1px solid var(--line-soft); padding-top: var(--space-3); }
.ov__usage-button { width: 100%; padding: var(--space-1); border-radius: var(--radius-sm); }
.ov__usage-button svg { width: 16px; height: 16px; color: var(--fg-muted); }
.ov__quick { display: grid; grid-template-columns: 1fr minmax(0, auto); margin: var(--space-2) var(--space-1) 0; gap: var(--space-2); font-size: var(--text-sm); color: var(--fg-subtle); }
.ov__quick dd { margin: 0; overflow-wrap: anywhere; text-align: right; color: var(--fg); }
.ov__compact, .ov__nav .ov__pick { display: none; }
/* The numbers: label over value, two to a row, no boxes. */
.ov__dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3) var(--space-4); margin: 0; }
.ov__num { display: grid; gap: 1px; min-width: 0; overflow-wrap: anywhere; }
.ov__num.is-wide { grid-column: 1 / -1; }
.ov__num dt { font-size: var(--text-xs); color: var(--fg-subtle); }
.ov__num dd { margin: 0; font-size: var(--text-md); font-weight: 560; color: var(--fg); }
.ov__num dd.is-quiet { font-size: var(--text-sm); font-weight: 400; color: var(--fg-faint); }
.ov__num-note { font-size: var(--text-xs); font-weight: 400; color: var(--ripe-error-fg); }

@container orc (max-height: 880px) {
  .step { padding-block: var(--space-2); }
  .steps li:not(:last-child) .step__mark::after { height: 23px; }
}
@container orc (max-width: 1080px) or (max-height: 620px) {
  .ov { --orc-pad: var(--space-3); }
  .ov__nav, .ov__side { padding: var(--space-3); }
}
@container orc (max-height: 620px) {
  .ov__quick { display: none; }
  .ov__nav { gap: var(--space-2); padding-block: var(--space-2); }
  .ov__usage { padding-top: var(--space-1); }
  .step { padding-block: var(--space-1); }
  .steps li:not(:last-child) .step__mark::after { height: 15px; }
  .ov__meter { flex-shrink: 0; }
}
@container orc (max-width: 879px) {
  .ov { grid-template-columns: 206px minmax(0, 1fr); }
  .ov__side { display: none; }
  .ov__compact { display: inline-flex; flex: none; white-space: normal; height: auto; min-height: 26px; }
}
@container orc (max-width: 700px) {
  .ov { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .ov__nav { flex-direction: row; align-items: center; justify-content: space-between; gap: var(--space-1); padding: var(--space-1); }
  .ov__nav .ov__pick { display: flex; flex: 1; }
  .steps, .ov__progress, .ov__meter, .ov__quick, .ov__usage-button span { display: none; }
  .ov__usage { padding: 0; border: 0; margin: 0; }
}
.ov__links { padding-top: var(--space-2); border-top: 1px solid var(--line-soft); }
.ov__links .step { padding-block: var(--space-1); min-height: 32px; }
.ov__back { margin: 0 0 var(--space-2); }
.ov--graph .ov__detail { display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: var(--space-2); }
.ov--graph .ov__back { display: none; }
.ov--graph:not(.ov--asking) .ov__side { display: none; }
.ov--graph .ov__compact { display: inline-flex; }
@container orc (width > 700px) {
  .ov--graph:not(.ov--asking) { grid-template-columns: clamp(200px, 18%, 270px) minmax(0, 1fr); }
}
.ov__more { display: none; }
/* Interpolate matching tracks only. The divider follows the pointer directly. */
@container orc (width > 930px) {
  .ov:not(.ov--resizing) { transition: grid-template-columns var(--dur-med) var(--ease-out); }
}
.ov--asking { grid-template-columns: clamp(200px, 18%, 270px) minmax(0, 1fr) min(var(--ask-size), 41%); }
.ov--asking .ov__side { position: relative; overflow: hidden; }
.ov__grip { position: absolute; inset: 0 auto 0 0; width: 6px; cursor: ew-resize; touch-action: none; }
.ov__grip:hover, .ov__grip:focus-visible { background: var(--accent-line); }
@container orc (max-width: 930px) {
  .ov--asking { grid-template-columns: minmax(0, 1fr) min(var(--ask-size), 48%); }
  .ov--asking .ov__nav { display: none; }
  .ov--asking .ov__side { display: block; }
  .ov__nav { transition: opacity var(--dur-med) var(--ease-out); }
  @starting-style { .ov__nav { opacity: 0.35; } }
}
@container orc (max-width: 700px) {
  .ov--asking { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
  .ov--asking .ov__detail, .ov__grip { display: none; }
  .ov__detail { transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out); }
  @starting-style { .ov__detail { opacity: 0.35; transform: translateX(calc(-1 * var(--space-2))); } }
}
@container orc (max-width: 700px) or (max-height: 555px) {
  .ov__links { display: none; }
  .ov__more { display: inline-flex; }
}
@container orc (max-width: 590px) {
  .ov__compact span { display: none; }
}
@container orc (max-width: 460px) {
  .ov__more span { display: none; }
  .ov__more, .ov__compact { padding-inline: var(--space-1); gap: var(--space-1); }
}
</style>
