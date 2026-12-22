<script setup lang="ts">
import type { Finding, Orchestration, Phase } from '~/types/orchestration'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { baseName } from '~/utils/paths'
import { graphTitle } from '~/utils/runGraph'
import { redactCredentials } from '~/utils/runRedaction'

/** Findings as rows: open one for what the reviewer wrote, the place it named, how it was looked at again and who fixes it. */
const props = defineProps<{ run: Orchestration; phase: Phase; findings: { persona: string; finding: Finding }[] }>()
const { t, personaName } = useOrchestratorWords()
const order = { open: 0, deferred: 1, fixed: 2 }
const rows = computed(() => [...props.findings].sort((a, b) => order[a.finding.status] - order[b.finding.status]))
const several = computed(() => new Set(props.findings.map(f => f.persona)).size > 1)
const dot = { open: 'error', deferred: 'waiting', fixed: 'done' } as const
const place = (where?: string) => where?.replace(/:\d+(?::\d+)?$/, '')
const under = (persona: string, f: Finding) => [
  t('orchestrator.overview.severity.' + f.severity), t('orchestrator.overview.findingState.' + f.status).toLocaleLowerCase(),
  several.value ? personaName(props.run.personas.find(p => p.id === persona)) : '', f.where ? baseName(f.where) : '',
].filter(Boolean).join(' · ')
const open = reactive(new Set<string>())
const toggle = (id: string) => { if (!open.delete(id)) open.add(id) }
const fixes = (id: string) => props.phase.tasks?.filter(x => x.fix?.findings.includes(id)) ?? []
const { data } = useRunData(props.run)
</script>

<template>
  <template v-if="rows.length">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('orchestrator.overview.findings') }}</h3><span class="tabular">{{ rows.length }}</span></div>
    <template v-for="{ persona, finding: f } in rows" :key="f.id">
      <button type="button" class="m-row m-row--end0 is-two" :aria-expanded="open.has(f.id)" :title="graphTitle(f.title)" @click="toggle(f.id)">
        <UiRipenessDot :status="dot[f.status]" />
        <span class="m-row__m"><span class="fi__t" :class="{ 'm-cut': !open.has(f.id) }">{{ graphTitle(f.title) }}</span><span class="m-row__s">{{ under(persona, f) }}</span></span>
      </button>
      <div v-if="open.has(f.id)" class="fi__b">
        <p v-if="f.detail" class="selectable">{{ redactCredentials(f.detail) }}</p>
        <p v-if="f.recheck" class="m-second selectable">{{ t('orchestrator.overview.round', { n: f.recheck.round }) }}: {{ redactCredentials(f.recheck.note) }}</p>
        <button v-if="f.where" type="button" class="fi__w m-mono" @click="openChanges(run, { phase: phase.id, path: place(f.where) })">{{ f.where }}</button>
        <button v-for="x in fixes(f.id)" :key="x.id" type="button" class="fi__w" @click="selectTask(run, data.steps, x.id)">{{ graphTitle(x.title) }}</button>
        <div v-if="canFeedback(run)"><UiButton size="sm" @click="feedback(run, { phase: phase.id, path: place(f.where), text: '' })">{{ t('teamUI.side.comment') }}</UiButton></div>
      </div>
    </template>
  </template>
</template>

<style scoped>
.fi__t { display: block; color: var(--fg); overflow-wrap: anywhere; }
.fi__b { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0 8px 8px 32px; color: var(--fg-muted); }
.fi__b p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.fi__w { justify-self: start; max-width: 100%; text-align: left; overflow-wrap: anywhere; color: var(--fg); text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
</style>
