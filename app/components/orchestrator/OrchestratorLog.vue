<script setup lang="ts">
import { Activity, CircleCheck, CircleX, MessageSquare, Play } from 'lucide-vue-next'
import type { Orchestration, OrchestrationEvent, OrchestrationEventKind } from '~/types/orchestration'
import { findingsOf } from '~/utils/orchestration'
import { plainLine, withFindingTitles } from '~/utils/orchestratorView'
import { redactCredentials } from '~/utils/runRedaction'
import { shortAgo, useNow } from '~/utils/time'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/** Everything that happened in a run, newest first, narrowed by who, which phase and what. */
const props = defineProps<{ run: Orchestration }>()
const ui = runView(props.run)
const now = useNow(15_000)
const { t, personaName, phaseName, eventText } = useOrchestratorWords()
const persona = (id: string) => props.run.personas.find(p => p.id === id)
const search = ref('')
const actor = ref('')
const phase = ref('')
const kind = ref('')
const people = computed(() => [{ value: '', label: t('teamUI.log.everyone') }, ...props.run.personas.map(p => ({ value: p.id, label: personaName(p) }))])
const phases = computed(() => [{ value: '', label: t('teamUI.log.phases') }, ...props.run.phases.map((p, i) => ({ value: String(i), label: phaseName(p) }))])
const kinds = computed(() => [{ value: '', label: t('teamUI.log.events') },
  ...[...new Map(props.run.events.map(e => [e.kind, e])).values()].map(e => ({ value: e.kind as string, label: eventText(e) }))])
const findings = computed(() => props.run.phases.flatMap(p => findingsOf(p)))
const events = computed(() => ui.dialog !== 'log' ? [] : props.run.events.filter(e =>
  (!actor.value || e.persona === actor.value) && (!kind.value || kind.value === e.kind) &&
  (!phase.value || String(e.phase) === phase.value) &&
  [eventText(e), e.text, e.persona && personaName(persona(e.persona)), e.phase != null && phaseName(props.run.phases[e.phase])]
    .join(' ').toLowerCase().includes(search.value.trim().toLowerCase())).reverse())
const line = (text: string) => redactCredentials(plainLine(withFindingTitles(text, findings.value)))
/** An event that only names its phase names it as the other views do. */
function said(e: OrchestrationEvent) {
  const p = e.phase === undefined ? undefined : props.run.phases[e.phase]
  return p && e.text === p.title ? phaseName(p) : line(e.text!)
}
function icon(kind: OrchestrationEventKind) {
  switch (kind) {
    case 'failed': case 'task-failed': case 'work-stopped': return CircleX
    case 'task-done': case 'phase-done': case 'done': return CircleCheck
    case 'task-started': case 'phase-started': case 'started': return Play
    case 'message': case 'steered': return MessageSquare
    default: return Activity
  }
}
const bad = (k: OrchestrationEventKind) => k === 'failed' || k === 'task-failed' || k === 'work-stopped'
</script>

<template>
  <UiDialog :open="ui.dialog === 'log'" :title="t('teamUI.menu.log')" :width="640" :height="640" @close="ui.dialog = ''">
    <div class="log__f">
      <UiSearch v-model="search" :label="t('runUI.search')" />
      <div class="log__s">
        <UiSelect v-model="actor" :label="t('orchestrator.overview.team')" :options="people" />
        <UiSelect v-model="phase" :label="t('runUI.phase')" :options="phases" />
        <UiSelect v-model="kind" :label="t('runUI.event')" :options="kinds" />
      </div>
    </div>
    <ol v-if="events.length" class="log selectable" role="list">
      <li v-for="(e, i) in events" :key="`${e.at}-${i}`">
        <component :is="icon(e.kind)" :class="bad(e.kind) ? 'is-fail' : 'm-quiet'" aria-hidden="true" />
        <div>
          <span class="m-name">{{ eventText(e) }}</span>
          <span class="m-quiet">{{ [e.persona && personaName(persona(e.persona)), e.phase !== undefined && e.text !== run.phases[e.phase]?.title && phaseName(run.phases[e.phase])].filter(Boolean).map(x => ' · ' + x).join('') }}</span>
          <div v-if="e.text" class="m-second">{{ said(e) }}</div>
        </div>
        <time class="m-small m-quiet tabular" :datetime="new Date(e.at).toISOString()" :title="new Date(e.at).toLocaleString()">{{ shortAgo(e.at, now) }}</time>
      </li>
    </ol>
    <p v-else class="m-quiet">{{ t(run.events.length ? 'teamUI.log.none' : 'orchestrator.overview.noActivity') }}</p>
  </UiDialog>
</template>

<style scoped>
.log__f { position: sticky; top: 0; z-index: 1; display: grid; gap: 8px; padding-bottom: 8px; background: var(--bg-raised); }
.log__s { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.log { margin: 0; padding: 0; list-style: none; }
.log li { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; padding: 8px 0; overflow-wrap: anywhere; }
.log li + li { border-top: 1px solid var(--line-soft); }
.log svg { width: 16px; height: 16px; margin-top: 2px; stroke-width: 1.75; }
</style>
