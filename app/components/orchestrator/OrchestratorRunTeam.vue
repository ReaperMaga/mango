<script setup lang="ts">
import { Activity, CircleCheck, CircleX, MessageSquare, Pencil, Play } from 'lucide-vue-next'
import { placements } from '~/utils/runTasks'
import { liveTool } from '~/utils/runWorkspace'
import { AGENTS } from '~/types/chat'
import type { Orchestration, OrchestrationEventKind } from '~/types/orchestration'
import { findingsOf, type OrchestrationStats } from '~/utils/orchestration'
import { personaRipeness, plainLine, withFindingTitles } from '~/utils/orchestratorView'
import { shortAgo, useNow } from '~/utils/time'
import { useThreads } from '~/stores/threads'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{ run: Orchestration; stats: OrchestrationStats | null; editable: boolean; logOnly?: boolean }>()
const emit = defineEmits<{ chat: [id: string]; edit: [id: string] }>()
const threads = useThreads()
const now = useNow(15_000)
const { t, personaName, roleShown, strictnessText, modelText, eventText } = useOrchestratorWords()
const persona = (id: string) => props.run.personas.find(p => p.id === id)
const people = computed(() => (props.stats?.personas ?? []).map(s => {
  const own = s.chat && threads.byId(s.chat)
  // As shown: with the turn a run driven elsewhere has under way (`threads.shown`).
  const chat = own && threads.shown(own)
  const p = persona(s.id)
  const decision = props.run.decisions?.find(d => d.status === 'pending' && d.persona === s.id)
  const tool = chat && liveTool(chat)
  const task = props.run.phases.flatMap(x => x.tasks ?? []).find(x => x.persona === s.id && x.status === 'working')
  const activity = decision ? t('runUI.needs')
    : chat && (chat.status === 'waiting' || chat.status === 'error') ? ''
    : tool ? t('runUI.' + tool.key, { name: tool.name ?? '' }) : task?.title
  return {
    ...s, decision, activity, group: p?.groupId,
    name: personaName(p),
    role: [roleShown(p), strictnessText(p)].filter(Boolean).join(' · '),
    model: modelText(s.agent, s.model, props.run.projectPath),
    chat: chat ? chat.id : null,
    dot: decision ? ('waiting' as const) : task && props.run.status === 'running' && (!chat || !['error', 'waiting'].includes(chat.status)) ? ('running' as const) : personaRipeness(s.state, props.run.status, chat ? chat.status : null),
  }
}))

const load = computed(() => {
  if (props.logOnly || props.run.status !== 'running') return
  const workers = people.value.filter(s => persona(s.id)?.role === 'worker')
  if (!workers.length) return
  const active = workers.filter(s => s.dot === 'running').length
  const label = t('runUI.workerLoad', { active, total: workers.length })
  if (active === workers.length) return { label }
  const p = props.run.phases.find(p => p.status !== 'done')
  const job = props.stats?.job.kind
  if (job === 'plan' || job === 'assign') return { label, wait: t('runUI.waitLead') }
  if (job === 'review') return { label, wait: t('runUI.waitReview') }
  if (job === 'build' || job === 'fix') return { label, wait: t('runUI.waitBuild') }
  if (!p || (job !== 'work' && job !== 'hold')) return { label }
  const { waits } = placements(props.run, p, p.tasks ?? [])
  const reasons = [...new Set(waits.values())].map(key => t('runUI.' + key))
  if (p.tasks?.some(t => t.isolated && t.status === 'done' && t.integration !== 'integrated')) {
    reasons.unshift(t('runUI.awaiting-integration'))
  }
  return { label, wait: reasons.join(' · ') || t('runUI.waitTasks') }
})

const LOG = 12
const allEvents = ref(false)
const search = ref('')
const actor = ref('')
const phase = ref('')
const kind = ref('')
const eventTypes = computed(() => [
  { value: '', label: t('runUI.event') },
  ...[...new Map(props.run.events.map(e => [e.kind, e])).values()].map(e => ({ value: e.kind, label: eventText(e) })),
])
const events = computed(() => props.run.events.filter(e => !props.logOnly ||
  ((!actor.value || e.persona === actor.value) && (!kind.value || kind.value === e.kind) &&
   (!phase.value || String(e.phase) === phase.value) &&
   [eventText(e), e.text, e.persona && personaName(persona(e.persona)), e.phase != null && props.run.phases[e.phase]?.title]
     .join(' ').toLowerCase().includes(search.value.trim().toLowerCase())))
  .slice(props.logOnly || allEvents.value ? 0 : -LOG).reverse())
const allFindings = computed(() => props.run.phases.flatMap(p => findingsOf(p)))
const eventLine = (text: string) => plainLine(withFindingTitles(text, allFindings.value))
function eventIcon(kind: OrchestrationEventKind) {
  switch (kind) {
    case 'failed': case 'task-failed': case 'work-stopped': return CircleX
    case 'task-done': case 'phase-done': case 'done': return CircleCheck
    case 'task-started': case 'phase-started': case 'started': return Play
    case 'message': case 'steered': return MessageSquare
    default: return Activity
  }
}
</script>

<template>
  <div class="team">
    <template v-if="!logOnly">
    <h3>{{ t('orchestrator.overview.team') }}</h3>
    <div v-if="load" class="team__load" role="status">
      <span class="tabular">{{ load.label }}</span>
      <span v-if="load.wait" class="run-muted">{{ load.wait }}</span>
    </div>
    <ul class="people" role="list">
      <li v-for="s in people" :key="s.id" class="person">
        <button
          type="button"
          class="person__row"
          :disabled="!s.chat"
          :title="s.chat ? t('orchestrator.overview.openChat', { name: s.name }) : t('orchestrator.overview.noChat')"
          @click="s.chat && emit('chat', s.chat)"
        >
          <UiRipenessDot :status="s.dot" :size="13" />
          <span class="person__info">
            <span class="person__name" :title="s.name">{{ s.name }}</span>
            <span v-if="s.activity" class="person__live" :class="{ 'is-waiting': s.decision }" :title="s.activity">{{ s.activity }}</span>
            <span class="person__model" :title="[AGENTS[s.agent].name, s.model, s.role].filter(Boolean).join(' · ')">
              <UiAgentIcon :agent="s.agent" />
              <span>{{ s.model }}<template v-if="s.role"> · {{ s.role }}</template></span>
            </span>
          </span>
          <span v-if="!s.activity" class="person__state" :class="`is-${s.dot}`">{{ run.status === 'done' ? t('orchestrator.state.done') : t(`orchestrator.overview.personaState.${s.state}`) }}</span>
        </button>
        <UiIconButton v-if="s.decision" size="sm" :label="t('runUI.decide')" @click="showDecisionInbox(run.id)"><MessageSquare /></UiIconButton>
        <UiIconButton v-if="editable && !s.group" size="sm" :label="t('orchestrator.setup.edit', { name: s.name })" @click="emit('edit', s.id)"><Pencil /></UiIconButton>
      </li>
    </ul>

    <span class="run-muted">{{ t('runUI.updated', { time: shortAgo(run.updatedAt, now) }) }}</span>
    </template>
    <div v-else class="run-stack">
      <h3>{{ t('runUI.activity') }}</h3>
      <input v-model="search" class="run-input" type="search" :placeholder="t('runUI.search')" :aria-label="t('runUI.search')">
      <div class="filters">
        <OrchestratorSelect v-model="actor" :label="t('orchestrator.overview.team')"
          :options="[{ value: '', label: t('orchestrator.overview.team') }, ...run.personas.map(p => ({ value: p.id, label: personaName(p) }))]" />
        <OrchestratorSelect v-model="phase" :label="t('runUI.phase')"
          :options="[{ value: '', label: t('orchestrator.overview.phases') }, ...run.phases.map((p, i) => ({ value: String(i), label: p.title }))]" />
        <OrchestratorSelect v-model="kind" :label="t('runUI.event')" :options="eventTypes" />
      </div>
    </div>
    <div class="activity" />
    <h3 v-if="!logOnly">{{ t('orchestrator.overview.activity') }}</h3>
    <ol v-if="events.length" class="log selectable" role="list">
      <li v-for="(e, i) in events" :key="`${e.at}-${i}`">
        <component :is="eventIcon(e.kind)" :class="`is-${e.kind}`" aria-hidden="true" />
        <div>
          <b>{{ eventText(e) }}</b>
          <span v-if="e.persona && persona(e.persona)"> · {{ personaName(persona(e.persona)) }}</span>
          <div v-if="e.phase !== undefined && e.text !== run.phases[e.phase]?.title">{{ run.phases[e.phase]?.title }}</div>
          <div v-if="e.text">{{ eventLine(e.text) }}</div>
        </div>
        <time class="tabular" :datetime="new Date(e.at).toISOString()" :title="new Date(e.at).toLocaleString()">{{ shortAgo(e.at, now) }}</time>
      </li>
    </ol>
    <p v-else>{{ t('orchestrator.overview.noActivity') }}</p>
    <UiButton v-if="!logOnly && !allEvents && run.events.length > LOG" size="sm" variant="ghost" @click="allEvents = true">{{ t('orchestrator.overview.showAll', { n: run.events.length }) }}</UiButton>
  </div>
</template>

<style scoped>
.team__load { display: grid; gap: var(--space-1); margin-bottom: var(--space-3); overflow-wrap: anywhere; }
.team { color: var(--fg-subtle); font-size: var(--text-sm); }
.filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: var(--space-2); }
h3 { margin: 0 0 var(--space-3); font-size: var(--text-lg); color: var(--fg); font-weight: 620; }
.people, .log { list-style: none; margin: 0; padding: 0; }
.person { display: flex; align-items: flex-start; gap: var(--space-1); }
/* The pencil sits on the name line, beside the state, not centred on the two lines. */
.person > .icon-btn { margin-top: calc(var(--space-2) + var(--text-md) * 0.75 - 11px); }
.person__row {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: baseline;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-1);
  border-radius: var(--radius-sm);
  text-align: left;
  color: inherit;
}
.person__row:disabled { opacity: 1; cursor: default; }
.person__row:enabled:hover { background: var(--bg-hover); }
.person__row:enabled:active { background: var(--bg-active); }
.person__info { display: grid; flex: 1; min-width: 0; gap: 2px; font-size: var(--text-xs); }
.person__live, .person__name, .person__model span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.person__name { font-size: var(--text-md); font-weight: 560; color: var(--fg); }
.person__model { display: flex; align-items: center; gap: var(--space-1); min-width: 0; }
.person__model svg { width: 13px; height: 13px; flex: none; }
.person__state { font-size: var(--text-xs); font-weight: 520; }
.is-running { color: var(--ripe-running-fg); }
.is-waiting { color: var(--ripe-waiting-fg); }
.is-error { color: var(--ripe-error-fg); }
.is-done { color: var(--ripe-done-fg); }
.activity { margin-top: var(--space-5); padding-top: var(--space-4); border-top: 1px solid var(--line-soft); }
.log li { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; gap: var(--space-2); position: relative; padding-bottom: var(--space-4); overflow-wrap: anywhere; }
.log li:not(:last-child)::after { content: ''; position: absolute; left: 8px; top: 24px; bottom: var(--space-1); width: 1px; background: var(--line); }
.log b { font-weight: 540; color: var(--fg); }
.log svg { width: 15px; height: 15px; margin-top: 2px; }
.log time { font-size: var(--text-xs); }
.log .is-failed, .log .is-task-failed, .log .is-work-stopped { color: var(--ripe-error); }
.log .is-done, .log .is-task-done, .log .is-phase-done { color: var(--ripe-done); }
</style>
