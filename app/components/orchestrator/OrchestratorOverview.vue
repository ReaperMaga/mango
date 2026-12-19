<script setup lang="ts">
import { MessageSquare, Pencil } from 'lucide-vue-next'
import { AGENTS } from '~/types/chat'
import type { Orchestration, Persona } from '~/types/orchestration'
import { findingsOf, type OrchestrationStats } from '~/utils/orchestration'
import { findingCounts, groupFindings } from '~/utils/reviewFindings'
import type { RunState } from '~/utils/orchestratorView'
import { formatCost, personaRipeness, plainLine, withFindingTitles } from '~/utils/orchestratorView'
import { formatTokens } from '~/agents/context'
import { formatDuration, shortAgo, useNow } from '~/utils/time'
import { useThreads } from '~/stores/threads'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A run under way or over: where it is (the meter and what happens now), the final summary, the phases,
 * and beside them the team with each persona's work, the numbers, and the log, newest first.
 */
const props = defineProps<{ run: Orchestration; stats: OrchestrationStats | null; state: RunState; readonly?: boolean }>()

const threads = useThreads()
const now = useNow(15_000)
const { t, personaName, roleShown, strictnessText, modelText, jobText, eventText } = useOrchestratorWords()

const running = computed(() => props.run.status === 'running')
const job = computed(() => (props.stats && props.run.status !== 'done' ? jobText(props.run, props.stats.job) : null))
const editable = computed(() => !props.readonly && (props.run.status === 'paused' || props.run.status === 'failed'))

/* ---------- team ---------- */
/** A persona's mark: its state in the run (the sidebar shows the same, `personaRipeness`). */
const dotOf = (s: OrchestrationStats['personas'][number]) => personaRipeness(s.state, props.run.status, s.chat ? threads.byId(s.chat)?.status : null)
const persona = (id: string | undefined) => props.run.personas.find(p => p.id === id)
const editing = ref<string | null>(null)
function openChat(chat: string | null) {
  if (chat && threads.byId(chat)) threads.show(chat)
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
const phases = computed(() => props.run.phases.map(phase => ({
  phase, rounds: phase.rounds.map(round => ({ round, groups: groupFindings(round) })),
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

/* ---------- activity ---------- */
const LOG = 40
const allEvents = ref(false)
const events = computed(() => {
  const list = [...props.run.events].reverse()
  return allEvents.value ? list : list.slice(0, LOG)
})
const phaseTitle = (i: number | undefined) => (i === undefined ? '' : props.run.phases[i]?.title ?? '')
/** A log line as plain text, finding ids (older runs logged the lead's answer) read as their titles. */
const allFindings = computed(() => props.run.phases.flatMap(p => findingsOf(p)))
const eventLine = (text: string) => plainLine(withFindingTitles(text, allFindings.value))
</script>

<template>
  <div class="ov">
    <div class="ov__main">
      <section class="ov__progress" :aria-label="t('orchestrator.overview.progress')">
        <OrchestratorMeter :run="run" :stats="stats" :state="state" />
        <div class="ov__progress-line">
          <span class="ov__figure tabular">{{ run.phases.length ? t('orchestrator.overview.phasesDone', { done: stats?.phasesDone ?? 0, total: run.phases.length }, run.phases.length) : t('orchestrator.overview.notPlanned') }}</span>
          <span v-if="job" class="ov__job"><span class="ov__job-when">{{ running ? t('orchestrator.overview.now') : t('orchestrator.overview.next') }}</span> {{ job }}</span>
        </div>
      </section>

      <OrchestratorMessages :run="run" />

      <OrchestratorDisclosure v-if="run.summary" :key="run.id" heading="h3" class="ov__summary">
        <template #label>{{ t('orchestrator.overview.summary') }}</template>
        <ChatMarkdown class="ov__md" :text="run.summary" />
      </OrchestratorDisclosure>

      <section v-if="run.phases.length" class="ov__phases">
        <h3 class="ov__head">{{ t('orchestrator.overview.phases') }}</h3>
        <ol class="ov__phase-list" role="list">
          <OrchestratorPhase
            v-for="({ phase: p, rounds }, i) in phases"
            :key="p.id"
            :run="run"
            :phase="p"
            :rounds="rounds"
            :index="i"
            :current="stats?.phase === i && run.status !== 'done'"
          />
        </ol>
      </section>
    </div>

    <aside class="ov__side">
      <section class="ov__team">
        <h3 class="ov__head">{{ t('orchestrator.overview.team') }}</h3>
        <ul class="ov__people" role="list">
          <li v-for="s in stats?.personas ?? []" :key="s.id" class="ov__person">
            <div
              class="ov__person-row"
              :class="{ 'is-link': !!s.chat && !!threads.byId(s.chat) }"
              :role="s.chat && threads.byId(s.chat) ? 'button' : undefined"
              :tabindex="s.chat && threads.byId(s.chat) ? 0 : undefined"
              :title="s.chat && threads.byId(s.chat) ? t('orchestrator.overview.openChat', { name: personaName(persona(s.id)) }) : t('orchestrator.overview.noChat')"
              @click="openChat(s.chat)"
              @keydown.enter.prevent="openChat(s.chat)"
            >
              <UiRipenessDot :status="dotOf(s)" :size="11" />
              <div class="ov__person-main">
                <div class="ov__person-line">
                  <span class="ov__person-name">{{ personaName(persona(s.id)) }}</span>
                  <span v-if="roleShown(persona(s.id))" class="ov__person-role">{{ roleShown(persona(s.id)) }}</span>
                  <span v-if="strictnessText(persona(s.id))" class="ov__person-role">{{ strictnessText(persona(s.id)) }}</span>
                  <span class="ov__person-state" :class="`is-${dotOf(s)}`">{{ run.status === 'done' ? t('orchestrator.state.done') : t(`orchestrator.overview.personaState.${s.state}`) }}</span>
                </div>
                <div class="ov__person-meta">
                  <UiAgentIcon :agent="s.agent" class="ov__agent" />
                  <span class="ov__person-model">{{ AGENTS[s.agent].name }} · {{ modelText(s.agent, s.model, run.projectPath) }}</span>
                </div>
                <div class="ov__person-meta tabular">{{ personaLine(s) }}</div>
              </div>
              <span class="ov__person-tools" @click.stop>
                <UiIconButton v-if="s.chat && threads.byId(s.chat)" size="sm" :label="t('orchestrator.overview.openChat', { name: personaName(persona(s.id)) })" @click="openChat(s.chat)"><MessageSquare /></UiIconButton>
                <UiIconButton v-if="editable" size="sm" :label="t('orchestrator.setup.edit', { name: personaName(persona(s.id)) })" :active="editing === s.id" @click="editing = editing === s.id ? null : s.id"><Pencil /></UiIconButton>
              </span>
            </div>
            <OrchestratorPersonaEditor v-if="editable && editing === s.id && persona(s.id)" class="ov__edit" :run="run" :persona="persona(s.id) as Persona" @done="editing = null" />
          </li>
        </ul>
      </section>

      <section class="ov__numbers">
        <h3 class="ov__head">{{ t('orchestrator.overview.numbers') }}</h3>
        <dl class="ov__dl">
          <div v-for="n in numbers" :key="n.label" class="ov__num" :class="{ 'is-wide': n.wide }">
            <dt>{{ n.label }}</dt>
            <dd class="tabular" :class="{ 'is-quiet': n.quiet }">{{ n.value }}<span v-if="n.note" class="ov__num-note"> · {{ n.note }}</span></dd>
          </div>
        </dl>
      </section>

      <section class="ov__activity">
        <h3 class="ov__head">{{ t('orchestrator.overview.activity') }}</h3>
        <ol v-if="events.length" class="ov__log selectable" role="list">
          <li v-for="(e, i) in events" :key="`${e.at}-${i}`" class="ov__event">
            <time class="ov__when tabular" :datetime="new Date(e.at).toISOString()" :title="new Date(e.at).toLocaleString()">{{ shortAgo(e.at, now) }}</time>
            <div class="ov__what">
              <span class="ov__kind" :class="{ 'is-error': e.kind === 'failed' || e.kind === 'task-failed' || e.kind === 'work-stopped', 'is-done': e.kind === 'done' || e.kind === 'phase-done' }">{{ eventText(e) }}</span>
              <span v-if="e.persona && persona(e.persona)" class="ov__by">{{ personaName(persona(e.persona)) }}</span>
              <span v-if="e.phase !== undefined && phaseTitle(e.phase) && e.text !== phaseTitle(e.phase)" class="ov__by">{{ phaseTitle(e.phase) }}</span>
              <span v-if="e.text" class="ov__text">{{ eventLine(e.text) }}</span>
            </div>
          </li>
        </ol>
        <p v-else class="ov__quiet">{{ t('orchestrator.overview.noActivity') }}</p>
        <button v-if="!allEvents && run.events.length > LOG" type="button" class="ov__more" @click="allEvents = true">{{ t('orchestrator.overview.showAll', { n: run.events.length }) }}</button>
      </section>
    </aside>
  </div>
</template>

<style scoped>
.ov { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 360px); gap: var(--space-8); align-items: start; }
.ov__main, .ov__side { display: grid; gap: var(--space-6); min-width: 0; }
/*
 * The team, the numbers and the log stay in view beside a long phase list: the column is pinned to the pane's
 * top and capped to its height (the pane is the `orc` size container), scrolling by itself when it must. The cap
 * leaves room for what follows the grid (Earlier runs, the pane's bottom padding), so the end of the list never
 * pushes the column up.
 */
.ov__side {
  position: sticky;
  top: var(--space-4);
  max-height: calc(100cqh - var(--space-4) * 2 - var(--space-10) - var(--space-12) - var(--space-6));
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.ov__head { margin: 0 0 var(--space-2); font-size: var(--text-md); font-weight: 620; color: var(--fg); }
.ov__summary { font-size: var(--text-md); font-weight: 620; color: var(--fg); }

.ov__progress { display: grid; gap: var(--space-2); }
.ov__progress-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px var(--space-4); font-size: var(--text-sm); }
.ov__figure { font-weight: 560; color: var(--fg); }
.ov__job { min-width: 0; color: var(--fg-muted); }
.ov__job-when { font-weight: 560; color: var(--fg-subtle); margin-right: 2px; }
.ov__md { font-size: var(--text-md); font-weight: 400; max-width: 75ch; }
.ov__phase-list { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line-soft); }

.ov__people { list-style: none; margin: 0; padding: 0; display: grid; gap: 1px; }
.ov__person-row {
  display: grid;
  grid-template-columns: 12px minmax(0, 1fr) auto;
  column-gap: var(--space-2);
  align-items: start;
  padding: 6px var(--space-1) 6px var(--space-2);
  border-radius: var(--radius-sm);
  transition: background var(--dur-fast) var(--ease-out);
}
.ov__person-row > :deep(.ripe) { margin-top: 3px; }
.ov__person-row.is-link { cursor: pointer; }
.ov__person-row.is-link:hover { background: var(--bg-hover); }
.ov__person-row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.ov__person-main { display: grid; gap: 1px; min-width: 0; }
.ov__person-line { display: flex; align-items: baseline; gap: var(--space-2); min-width: 0; }
.ov__person-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm); font-weight: 600; color: var(--fg); }
.ov__person-role { flex: none; font-size: var(--text-xs); color: var(--fg-subtle); }
.ov__person-state { flex: none; margin-left: auto; font-size: var(--text-xs); font-weight: 560; color: var(--fg-subtle); }
.ov__person-state.is-running { color: var(--ripe-running-fg); }
.ov__person-state.is-waiting { color: var(--ripe-waiting-fg); }
.ov__person-state.is-error { color: var(--ripe-error-fg); }
.ov__person-state.is-done { color: var(--ripe-done-fg); }
.ov__person-meta { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: var(--text-xs); color: var(--fg-faint); }
.ov__person-model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-subtle); }
.ov__agent { width: 12px; height: 12px; flex: none; }
.ov__person-tools { display: flex; gap: 1px; opacity: 0; transition: opacity var(--dur-fast) var(--ease-out); }
.ov__person-row:hover .ov__person-tools, .ov__person-row:focus-within .ov__person-tools { opacity: 1; }
.ov__edit { padding-left: var(--space-5); }

/* The numbers: label over value, two to a row, no boxes. */
.ov__dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3) var(--space-4); margin: 0; }
.ov__num { display: grid; gap: 1px; min-width: 0; }
.ov__num.is-wide { grid-column: 1 / -1; }
.ov__num dt { font-size: var(--text-xs); color: var(--fg-subtle); }
.ov__num dd { margin: 0; font-size: var(--text-md); font-weight: 560; color: var(--fg); }
.ov__num dd.is-quiet { font-size: var(--text-sm); font-weight: 400; color: var(--fg-faint); }
.ov__num-note { font-size: var(--text-xs); font-weight: 400; color: var(--ripe-error-fg); }

.ov__log { list-style: none; margin: 0; padding: 0 var(--space-1) 0 0; display: grid; gap: var(--space-2); max-height: 280px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.ov__event { display: grid; grid-template-columns: 4ch minmax(0, 1fr); gap: var(--space-2); font-size: var(--text-xs); }
.ov__when { color: var(--fg-faint); text-align: right; }
.ov__what { display: flex; flex-wrap: wrap; gap: 0 6px; min-width: 0; line-height: var(--leading-normal); }
.ov__kind { font-weight: 560; color: var(--fg-muted); }
.ov__kind.is-error { color: var(--ripe-error-fg); }
.ov__kind.is-done { color: var(--ripe-done-fg); }
.ov__by { color: var(--fg-subtle); }
.ov__text { flex-basis: 100%; min-width: 0; color: var(--fg-muted); overflow-wrap: anywhere; }
.ov__quiet { margin: 0; font-size: var(--text-xs); color: var(--fg-faint); }
.ov__more { margin-top: var(--space-2); padding: 0; font-size: var(--text-xs); color: var(--accent-ink); }
.ov__more:hover { text-decoration: underline; }

@container orc (max-width: 860px) {
  .ov { grid-template-columns: minmax(0, 1fr); gap: var(--space-6); }
  .ov__side { position: static; max-height: none; overflow: visible; }
  .ov__dl { grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); }
}
</style>
