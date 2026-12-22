<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { Evidence, Phase } from '~/types/orchestration'
import type { RunData } from '~/composables/runWorkspace'
import { useStepWords } from '~/composables/runStepWords'
import { criterionState } from '~/utils/criterionEvidence'
import { findingsOf } from '~/utils/orchestration'
import { graphTitle } from '~/utils/runGraph'
import { redactCredentials } from '~/utils/runRedaction'
import { closeId } from '~/utils/runSteps'
import { reportTasks, type Capture } from '~/utils/runWorkspace'
import { plainLine, withFindingTitles } from '~/utils/orchestratorView'

/** What a run made: its pictures, what its checks prove, what the team reported, its files. One phase or all of them, newest first. */
const props = defineProps<{ data: RunData }>()
const ui = runView(props.data.run)
const { t, personaName } = useStepWords(() => props.data)
const run = computed(() => props.data.run)
const begun = computed(() => run.value.phases.filter(p => p.status !== 'pending' || p.evidence?.length))
const only = computed(() => begun.value.find(p => p.id === ui.only))
const phases = computed(() => only.value ? [only.value] : [...begun.value].reverse())
const items = computed<MenuItem[]>(() => [
  { label: t('teamUI.made.all'), check: 'radio', checked: !only.value, onSelect: () => { ui.only = '' } },
  ...begun.value.map((p, i): MenuItem => ({ label: graphTitle(p.title), check: 'radio', checked: only.value === p, divider: !i, onSelect: () => { ui.only = p.id } })),
])
const phaseTitle = (id: string) => graphTitle(run.value.phases.find(p => p.id === id)?.title)

const pictures = computed(() => phases.value.flatMap(p => props.data.groups.filter(g => g[0]!.phase === p.id)))
const count = computed(() => pictures.value.reduce((n, g) => n + g.length, 0))
const under = (g: Capture[]) => [phaseTitle(g[0]!.phase) + (g.length > 1 ? `, ${t('teamUI.made.both')}` : ''), g.at(-1)!.stale ? t('runUI.outdated') : ''].filter(Boolean).join(' · ')

/** Each check with how far it is proven, and beside them what the tools saw outside the plan. */
const checks = computed(() => phases.value.flatMap(p => p.criteria?.length
  ? p.criteria.map(c => ({ key: p.id + c.id, phase: p, text: redactCredentials(c.description), state: criterionState(p, c) as string }))
  : (p.checks ?? []).map(text => ({ key: p.id + text, phase: p, text: redactCredentials(text), state: 'unverified' }))))
const proven = computed(() => checks.value.filter(c => c.state === 'passed').length)
const mark = (s: string) => ({ passed: 'done', failed: 'error', pending: 'idle' } as const)[s] ?? 'waiting'
const tone = (s: string) => ({ passed: 'm-quiet', failed: 'is-fail', pending: 'm-quiet' } as const)[s] ?? 'is-wait'
const tests = computed(() => phases.value.flatMap(p => (p.evidence ?? []).filter(e => e.source === 'tool' && e.file?.kind !== 'image').map(e => ({ p, e }))))
const reports = computed(() => phases.value.flatMap(p => reportTasks(p).map(task => ({ p, task }))))
const documents = computed(() => phases.value.flatMap(p => (p.evidence ?? []).filter(e => e.source !== 'tool' && e.file?.kind !== 'image').map(e => ({ p, e }))))
const person = (id: string) => personaName(run.value.personas.find(x => x.id === id))
const evidenceTitle = (p: Phase, e: Evidence) => e.file?.name || p.tasks?.find(x => x.id === e.task)?.title
  || p.criteria?.find(c => c.id === e.criterion)?.description || plainLine(withFindingTitles(e.summary.split('\n')[0] ?? '', findingsOf(p))) || t('runUI.' + e.source)

const files = computed(() => new Set(phases.value.flatMap(p => p.changes?.files ?? [])).size)
const commits = computed(() => phases.value.filter(p => p.delivery?.head && p.delivery.head !== p.delivery.start || p.status === 'done' && !p.skipped && run.value.settings.commit).length)
const over = computed(() => run.value.status === 'done' && run.value.summary && !only.value)
const opened = reactive(new Set<string>())
const toggle = (id: string) => { if (!opened.delete(id)) opened.add(id) }
</script>

<template>
  <div class="made">
    <div class="made__h">
      <h1 class="m-h1">{{ t('teamUI.made.title') }}</h1>
      <UiMenu v-if="begun.length" :items="items" :width="264" placement="bottom-end" :label="t('runUI.phase')">
        <template #default="{ toggle: show, open }"><UiButton variant="ghost" size="sm" aria-haspopup="menu" :aria-expanded="open" @click="show"><span class="m-cut">{{ only ? graphTitle(only.title) : t('teamUI.made.all') }}</span><ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
      </UiMenu>
    </div>
    <ChatMarkdown v-if="over" class="made__sum selectable" :text="redactCredentials(run.summary!)" :base="run.projectPath" />

    <h2 class="m-h2">{{ t('teamUI.made.pictures') }}<span v-if="count" class="made__n">{{ count }}</span></h2>
    <div v-if="pictures.length" class="made__pics">
      <figure v-for="g in pictures" :key="g[0]!.group">
        <OrchestratorThumb :run="run" :shot="g.at(-1)!" @open="ui.shot = g.at(-1)!.id" />
        <figcaption><span class="m-cut" :title="g.at(-1)!.title">{{ g.at(-1)!.title }}</span><span class="m-small m-quiet m-cut">{{ under(g) }}</span></figcaption>
      </figure>
    </div>
    <p v-else class="made__none">{{ t(only ? 'teamUI.made.noneHere' : 'teamUI.made.noPictures') }}</p>

    <h2 class="m-h2">{{ t('teamUI.made.checks') }}<span v-if="checks.length" class="made__n">{{ t('teamUI.proven', { n: proven, total: checks.length }) }}</span></h2>
    <button v-for="c in checks" :key="c.key" type="button" class="m-set is-go" @click="selectStep(run, closeId(c.phase.id))">
      <span class="m-set__i"><UiRipenessDot :status="mark(c.state)" /></span>
      <span><span class="made__t">{{ c.text }}</span><span class="m-set__s">{{ phaseTitle(c.phase.id) }}</span></span>
      <span class="m-small" :class="tone(c.state)">{{ t('teamUI.check.' + c.state) }}</span>
    </button>
    <p v-if="!checks.length" class="made__none">{{ t('teamUI.made.noChecks') }}</p>

    <template v-if="tests.length">
      <h2 class="m-h2">{{ t('teamUI.made.tests') }}<span class="made__n">{{ tests.length }}</span></h2>
      <div v-for="{ p, e } in tests" :key="p.id + e.id">
        <button type="button" class="m-set is-go" :aria-expanded="opened.has(e.id)" @click="toggle(e.id)">
          <span><code class="made__t m-mono">{{ redactCredentials(e.command || evidenceTitle(p, e)) }}</code><span class="m-set__s">{{ phaseTitle(p.id) }}</span></span>
          <span class="m-small" :class="e.stale ? 'is-wait' : e.exit ? 'is-fail' : 'm-quiet'">{{ e.stale ? t('runUI.outdated') : e.exit != null ? t('runUI.exit', { n: e.exit }) : t('runUI.unverified') }}</span>
        </button>
        <div v-if="opened.has(e.id)" class="made__more"><OrchestratorEvidence :run="run" :phase="p" :evidence="e" /></div>
      </div>
    </template>

    <h2 class="m-h2">{{ t('teamUI.made.reports') }}<span v-if="reports.length + documents.length" class="made__n">{{ reports.length + documents.length }}</span></h2>
    <button v-for="{ p, task } in reports" :key="p.id + task.id" type="button" class="m-set is-go" @click="selectTask(run, data.steps, task.id)">
      <span><span class="made__t">{{ graphTitle(task.title) }}</span><span class="m-set__s">{{ phaseTitle(p.id) }}</span></span>
      <span class="m-small m-quiet">{{ person(task.persona) }}</span>
    </button>
    <div v-for="{ p, e } in documents" :key="p.id + e.id">
      <button type="button" class="m-set is-go" :aria-expanded="opened.has(e.id)" @click="toggle(e.id)">
        <span><span class="made__t">{{ redactCredentials(evidenceTitle(p, e)) }}</span><span class="m-set__s">{{ phaseTitle(p.id) }}</span></span>
        <span class="m-small m-quiet">{{ person(e.actor) }}</span>
      </button>
      <div v-if="opened.has(e.id)" class="made__more"><OrchestratorEvidence :run="run" :phase="p" :evidence="e" /></div>
    </div>
    <p v-if="!reports.length && !documents.length" class="made__none">{{ t('teamUI.made.none') }}</p>

    <h2 class="m-h2">{{ t('teamUI.made.files') }}</h2>
    <button type="button" class="m-set is-go" @click="openChanges(run, { phase: only?.id })"><span>{{ t('teamUI.made.changed') }}</span><span class="m-quiet tabular">{{ files }}</span></button>
    <div class="m-set"><span>{{ t('teamUI.made.commits') }}</span><span class="m-quiet tabular">{{ commits }}</span></div>
  </div>
</template>

<style scoped>
.made { padding: 24px 0 32px; }
.made__h { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 0 16px 0 24px; }
.made :deep(.made__sum) { margin-top: 12px; padding: 0 24px; font-size: var(--text-lg); line-height: var(--lh-lg); }
.made__n { font-weight: 400; color: var(--fg-subtle); }
.made__none { margin: 0; padding: 0 24px; color: var(--fg-muted); }
.made__pics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; padding: 0 24px; }
.made__pics figure { min-width: 0; margin: 0; }
.made__pics :deep(.thumb) { width: 100%; }
.made__pics figcaption { display: grid; padding-top: 6px; }
.made__t { display: block; overflow-wrap: anywhere; }
.made__more { padding: 4px 24px 16px; }
@container run (max-width: 560px) { .made__pics { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
