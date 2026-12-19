<script setup lang="ts">
import { ChartNoAxesColumn, Check, ChevronRight, Users } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import type { OrchestrationStats } from '~/utils/orchestration'
import { findingCounts, groupFindings } from '~/utils/reviewFindings'
import type { RunState } from '~/utils/orchestratorView'
import { formatCost, phaseState, selectedPhaseIndex } from '~/utils/orchestratorView'
import { formatTokens } from '~/agents/context'
import { formatDuration } from '~/utils/time'
import { useThreads } from '~/stores/threads'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A run under way or over: where it is (the meter and what happens now), the final summary, the phases,
 * and beside them the team with each persona's work, the numbers, and the log, newest first.
 */
const props = defineProps<{ run: Orchestration; stats: OrchestrationStats | null; state: RunState; readonly?: boolean }>()

const threads = useThreads()
const { t, personaName, jobText } = useOrchestratorWords()

const running = computed(() => props.run.status === 'running')
const job = computed(() => (props.stats && props.run.status !== 'done' ? jobText(props.run, props.stats.job) : null))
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
  index, phase, done: phase.tasks?.filter(t => t.status === 'done').length ?? 0,
  rounds: phase.rounds.map(round => ({ round, groups: groupFindings(round) })),
})))
const counts = computed(() => findingCounts(phases.value.flatMap(p => p.rounds.flatMap(r => r.groups))))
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
const chosen = ref<string | null>(null)
const results = ref(false)
const selected = computed(() => phases.value[selectedPhaseIndex(props.run.phases, props.stats?.phase ?? null, chosen.value)])
const others = computed(() => phases.value.filter(p => p.phase.status === 'done' && !p.phase.skipped && p !== selected.value))
const nav = ref<HTMLElement | null>(null)

function select(index: number) {
  chosen.value = index === props.stats?.phase ? null : phases.value[index]?.phase.id ?? null
  results.value = false
}

watch(() => selected.value?.phase.id, (id) => {
  if (chosen.value !== id) chosen.value = null
  results.value = false
  revealSelection()
}, { flush: 'post' })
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
  nav.value?.querySelectorAll('button')[next]?.focus()
}
</script>

<template>
  <div class="ov">
    <nav class="ov__nav island" :aria-label="t('orchestrator.overview.phases')">
      <div class="ov__progress">
        <h3>{{ t('orchestrator.overview.phases') }}</h3>
        <span v-if="phases.length" class="tabular">{{ t('orchestrator.overview.completed', { done: stats?.phasesDone ?? 0, total: phases.length }) }}</span>
      </div>
      <OrchestratorMeter class="ov__meter" :run="run" :stats="stats" :state="state" :max-segments="20" />
      <ol ref="nav" class="steps" role="list">
        <li v-for="{ phase, index, done } in phases" :key="phase.id">
          <button
            type="button"
            class="step"
            :class="{ 'is-done': phaseState(phase) === 'done', 'is-current': index === stats?.phase }"
            :aria-pressed="selected?.phase.id === phase.id"
            :title="phase.title"
            @click="select(index)"
            @keydown.down.prevent="move($event, index)"
            @keydown.up.prevent="move($event, index)"
          >
            <span class="step__mark tabular"><Check v-if="phaseState(phase) === 'done'" aria-hidden="true" /><template v-else>{{ index + 1 }}</template></span>
            <span class="step__info">
              <span class="step__title">{{ phase.title }}</span>
              <span class="step__meta">
                {{ t(`orchestrator.overview.phaseState.${phaseState(phase)}`) }}
                <template v-if="phase.tasks?.length"> · {{ t('orchestrator.overview.tasksValue', { done, total: phase.tasks.length }) }}</template>
              </span>
            </span>
            <ChevronRight v-if="selected?.phase.id === phase.id" class="step__caret" aria-hidden="true" />
          </button>
        </li>
      </ol>
      <select v-if="phases.length" class="ov__pick" :value="selected?.index" :aria-label="t('orchestrator.overview.phases')" @change="select(Number(($event.target as HTMLSelectElement).value))">
        <option v-for="{ phase, index } in phases" :key="phase.id" :value="index">{{ index + 1 }} · {{ phase.title }} · {{ t(`orchestrator.overview.phaseState.${phaseState(phase)}`) }}</option>
      </select>
      <UiButton class="ov__compact" size="sm" @click="team = true"><Users /> {{ t('orchestrator.overview.teamActivity') }}</UiButton>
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

    <OrchestratorMessages :run="run" :phase-id="selected?.phase.id">
      <OrchestratorDisclosure v-if="run.summary" :key="`summary-${selected?.phase.id}`" heading="h3" class="ov__summary" :default-open="!chosen && run.status === 'done'">
        <template #label>{{ t('orchestrator.overview.summary') }}</template>
        <ChatMarkdown class="ov__md selectable" :text="run.summary" />
      </OrchestratorDisclosure>
      <OrchestratorPhase
        v-if="selected"
        :key="selected.phase.id"
        :run="run"
        :phase="selected.phase"
        :rounds="selected.rounds"
        :index="selected.index"
        :results="results"
        @results="results = !results"
      />
      <p v-else>{{ t('orchestrator.overview.notPlanned') }}</p>
      <section v-if="results && others.length" class="ov__compare">
        <h3>{{ t('orchestrator.overview.compare') }}</h3>
        <OrchestratorDisclosure v-for="{ phase, index, rounds } in others" :key="phase.id">
          <template #label>{{ phase.title }}</template>
          <OrchestratorPhaseResults
            :label="t('orchestrator.overview.phaseResults', { n: index + 1 })"
            :phase="phase"
            :run="run"
            :deferred="rounds.flatMap(r => r.groups).filter(f => f.status === 'deferred')"
          />
        </OrchestratorDisclosure>
      </section>
      <p v-if="job" class="ov__job"><b>{{ running ? t('orchestrator.overview.now') : t('orchestrator.overview.next') }}</b> {{ job }}</p>
    </OrchestratorMessages>

    <aside class="ov__side island">
      <OrchestratorRunTeam :run="run" :stats="stats" :editable="editable" @chat="openChat" @edit="edit" />
    </aside>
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
  min-height: 260px;
  display: grid;
  grid-template-columns: clamp(212px, 21%, 320px) minmax(0, 1fr) clamp(236px, 24%, 380px);
  grid-template-rows: minmax(0, 1fr);
  gap: var(--island-gap);
}
.ov__nav, .ov__side { padding: var(--orc-pad) var(--space-4); overflow: auto; }
.ov__nav { display: flex; flex-direction: column; gap: var(--space-3); }
.ov__progress, .ov__usage-button { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-1); }
h3, .ov__summary, .ov__usage-button { margin: 0; font-size: var(--text-lg); color: var(--fg); font-weight: 620; }
.ov__progress span, .ov__job { font-size: var(--text-sm); color: var(--fg-subtle); }
.ov__job { margin: var(--space-4) 0 0; overflow-wrap: anywhere; }
.ov__job b { color: var(--fg-muted); }
.ov__summary { margin-bottom: var(--space-4); }
.ov__md { font-size: var(--text-md); font-weight: 400; max-width: 75ch; }
.ov__compare { margin-top: var(--space-5); }
.steps { list-style: none; margin: 0; padding: 0; flex: 1; min-height: 100px; overflow: auto; scrollbar-width: thin; }
.step {
  width: 100%;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-2);
  border-radius: var(--radius-md);
  text-align: left;
  color: var(--fg-muted);
  transition: background var(--dur-fast) var(--ease-out);
}
.step:hover, .ov__usage-button:hover { background: var(--bg-hover); }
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
.ov__usage { border-top: 1px solid var(--line-soft); padding-top: var(--space-3); }
.ov__usage-button { width: 100%; padding: var(--space-1); border-radius: var(--radius-sm); }
.ov__usage-button svg { width: 16px; height: 16px; color: var(--fg-muted); }
.ov__quick { display: grid; grid-template-columns: 1fr minmax(0, auto); margin: var(--space-2) var(--space-1) 0; gap: var(--space-2); font-size: var(--text-sm); color: var(--fg-subtle); }
.ov__quick dd { margin: 0; overflow-wrap: anywhere; text-align: right; color: var(--fg); }
.ov__compact, .ov__pick { display: none; }
/* The numbers: label over value, two to a row, no boxes. */
.ov__dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3) var(--space-4); margin: 0; }
.ov__num { display: grid; gap: 1px; min-width: 0; }
.ov__num.is-wide { grid-column: 1 / -1; }
.ov__num dt { font-size: var(--text-xs); color: var(--fg-subtle); }
.ov__num dd { margin: 0; font-size: var(--text-md); font-weight: 560; color: var(--fg); }
.ov__num dd.is-quiet { font-size: var(--text-sm); font-weight: 400; color: var(--fg-faint); }
.ov__num-note { font-size: var(--text-xs); font-weight: 400; color: var(--ripe-error-fg); }

@container orc (max-width: 1080px) or (max-height: 620px) {
  .ov { --orc-pad: var(--space-3); }
  .ov__nav, .ov__side { padding: var(--space-3); }
  .step { padding-block: var(--space-2); }
  .steps li:not(:last-child) .step__mark::after { height: 23px; }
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
@container orc (max-width: 599px) {
  .ov { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); min-height: 274px; }
  .ov__nav { flex-direction: row; align-items: center; justify-content: space-between; gap: var(--space-1); padding: var(--space-1); }
  .ov__pick { display: block; min-width: 0; flex: 1; background: var(--bg-panel); color: var(--fg); font: inherit; border: 1px solid var(--line); border-radius: var(--radius-sm); height: 30px; }
  .steps, .ov__progress, .ov__meter, .ov__quick, .ov__usage-button span { display: none; }
  .ov__usage { padding: 0; border: 0; }
}
</style>
