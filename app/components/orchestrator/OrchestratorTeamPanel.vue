<script setup lang="ts">
import { MessageSquare, Pencil } from 'lucide-vue-next'
import { AGENTS } from '~/types/chat'
import type { RunData } from '~/composables/runWorkspace'
import { useStepWords } from '~/composables/runStepWords'
import { formatTokens } from '~/agents/context'
import { groupFindings } from '~/utils/reviewFindings'
import { graphTitle } from '~/utils/runGraph'
import { formatCost, personaRipeness } from '~/utils/orchestratorView'
import { liveTool } from '~/utils/runWorkspace'
import { placements } from '~/utils/runTasks'
import { formatDuration, shortAgo, useNow } from '~/utils/time'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'

/** The team and what each does now, what is still open, what was made so far and what it cost. */
const props = defineProps<{ data: RunData }>()
const orch = useOrchestrator()
const threads = useThreads()
const now = useNow(15_000)
const run = computed(() => props.data.run)
const ui = runView(run.value)
const { t, personaName, roleShown, strictnessText, modelText, doer, doing, title } = useStepWords(() => props.data)
const stats = computed(() => { void now.value; return orch.statsOf(run.value.id) })
const editable = computed(() => !run.value.archived && !orch.drivenElsewhere(run.value.id) && ['paused', 'failed'].includes(run.value.status))

const all = computed(() => [...props.data.steps.all.values()])
const people = computed(() => (stats.value?.personas ?? []).map(s => {
  const p = run.value.personas.find(x => x.id === s.id)
  const own = s.chat ? threads.byId(s.chat) : null
  // As shown: with the turn a run driven elsewhere has under way (`threads.shown`).
  const chat = own && threads.shown(own)
  const mine = all.value.filter(x => doer(x) === s.id)
  const step = mine.find(x => x.state === 'wait') ?? mine.find(x => x.state === 'run')
  const decision = run.value.decisions?.some(d => d.status === 'pending' && d.persona === s.id)
  const asks = chat?.status === 'waiting' && run.value.status === 'running'
  const tool = run.value.status === 'running' && chat && liveTool(chat)
  const live = decision || asks ? { text: t(decision ? 'teamUI.hasQuestion' : 'runUI.needs'), tone: 'is-wait' }
    : chat?.status === 'error' && run.value.status !== 'done' ? { text: t('orchestrator.overview.personaState.failed'), tone: 'is-fail' }
      : tool ? { text: t('runUI.' + tool.key, { name: tool.name ?? '' }), tone: 'is-run' }
        : step?.state === 'run' ? { text: step.kind === 'task' ? title(step) : doing(step), tone: 'is-run' } : null
  const about = [modelText(s.agent, s.model, run.value.projectPath), strictnessText(p)].filter(Boolean).join(' · ')
  const usage = [
    t('orchestrator.overview.turns', s.turns), s.tokensIn + s.tokensOut ? t('orchestrator.overview.tokens', { n: formatTokens(s.tokensIn + s.tokensOut) }) : '',
    formatCost(s.costUsd), s.role === 'reviewer' ? t('orchestrator.overview.findingsRaised', s.findings) : '',
  ].filter(Boolean).join(' · ')
  return {
    id: s.id, agent: s.agent, group: p?.groupId, name: personaName(p), live, about, step, chat: own?.id ?? null,
    dot: live?.tone === 'is-wait' ? 'waiting' as const : live?.tone === 'is-run' ? 'running' as const : personaRipeness(s.state, run.value.status, chat ? chat.status : null),
    tip: [personaName(p), [AGENTS[s.agent].name, about, roleShown(p)].filter(Boolean).join(' · '), own ? usage : t('orchestrator.overview.noChat')].join('\n'),
  }
}))
function open(p: (typeof people.value)[number]) {
  const step = p.step ?? all.value.findLast(s => doer(s) === p.id && s.state !== 'plan' && s.state !== 'skip')
  if (step) selectStep(run.value, step.id, { reveal: true })
  else if (p.chat) threads.show(p.chat)
}

/** How many of the workers have something to do, and why the others do not. */
const load = computed(() => {
  if (run.value.status !== 'running') return null
  const workers = people.value.filter(s => run.value.personas.find(p => p.id === s.id)?.role === 'worker')
  const active = workers.filter(s => s.dot === 'running').length
  if (!workers.length || active === workers.length) return null
  const label = t('runUI.workerLoad', { active, total: workers.length })
  const job = stats.value?.job.kind
  if (job === 'plan' || job === 'assign') return [label, t('runUI.waitLead')]
  if (job === 'review') return [label, t('runUI.waitReview')]
  if (job === 'build' || job === 'fix') return [label, t('runUI.waitBuild')]
  const p = run.value.phases.find(x => x.status !== 'done')
  if (!p || (job !== 'work' && job !== 'hold')) return [label]
  const reasons = [...new Set(placements(run.value, p, p.tasks ?? []).waits.values())].map(key => t('runUI.' + key))
  if (p.tasks?.some(x => x.isolated && x.status === 'done' && x.integration !== 'integrated')) reasons.unshift(t('runUI.awaiting-integration'))
  return [label, reasons.join(' · ') || t('runUI.waitTasks')]
})

const grouped = computed(() => run.value.phases.flatMap(p => p.rounds.flatMap((r, i) => groupFindings(r).map(g => ({ g, phase: p.id, round: i + 1 })))))
const open_ = computed(() => grouped.value.filter(x => x.g.status !== 'fixed'))
function openFinding(x: (typeof grouped.value)[number]) {
  const step = all.value.find(s => s.phase === x.phase && s.round === x.round && (s.kind === 'review' || s.kind === 'again') && s.who === x.g.reports[0]?.persona)
  if (step) selectStep(run.value, step.id, { reveal: true })
}
const files = computed(() => new Set(run.value.phases.flatMap(p => p.changes?.files ?? [])).size)
const commits = computed(() => run.value.settings.commit ? run.value.phases.filter(p => p.status === 'done' && !p.skipped).length : 0)
const numbers = computed(() => {
  const s = stats.value
  if (!s) return []
  const fixed = grouped.value.length - open_.value.length
  return [
    [t('teamUI.side.time'), s.activeMs >= 1000 ? formatDuration(s.activeMs) : ''],
    [t('teamUI.side.agents'), s.busyMs >= 1000 ? formatDuration(s.busyMs) : ''],
    [t('orchestrator.overview.turnsLabel'), String(s.turns)],
    [t('graphUI.metric.tokens'), t('teamUI.side.tokens', { in: formatTokens(s.tokensIn), out: formatTokens(s.tokensOut) })],
    [t('orchestrator.overview.cost'), formatCost(s.costUsd) ?? t('orchestrator.overview.notReported')],
    [t('orchestrator.overview.tasksLabel'), t('orchestrator.overview.tasksValue', { done: s.tasks.done, total: s.tasks.total }) + (s.tasks.failed ? ` · ${t('orchestrator.overview.failedCount', { n: s.tasks.failed })}` : '')],
    [t('orchestrator.overview.roundsLabel'), String(s.rounds)],
    [t('orchestrator.overview.findings'), grouped.value.length ? t('teamUI.side.fixed', { n: fixed, total: grouped.value.length }) : ''],
  ].filter(n => n[1])
})
function look(at: 'time' | 'graph' | 'made') { ui.look = at; showRun(run.value) }
</script>

<template>
  <OrchestratorAnswers v-if="ui.transcript.length || ui.asking" :data="data" />
  <div class="m-head"><h3>{{ t('orchestrator.overview.team') }}</h3><span class="tabular">{{ people.length }}</span></div>
  <div v-for="p in people" :key="p.id" class="m-row is-two can tp__p" role="button" tabindex="0" :title="p.tip" @click="open(p)" @keydown.enter.self="open(p)" @keydown.space.self.prevent="open(p)">
    <UiRipenessDot :status="p.dot" />
    <span class="m-row__m"><span class="m-row__t tp__n"><span class="m-cut">{{ p.name }}</span></span><span class="m-row__s" :class="p.live?.tone">{{ p.live?.text ?? p.about }}</span></span>
    <span class="m-row__e">
      <span class="m-row__rest"><UiAgentIcon :agent="p.agent" /></span>
      <span class="m-row__hover">
        <UiIconButton v-if="editable && !p.group" :label="t('orchestrator.setup.edit', { name: p.name })" @click.stop="ui.person = p.id"><Pencil /></UiIconButton>
        <UiIconButton :label="p.chat ? t('orchestrator.overview.openChat', { name: p.name }) : t('orchestrator.overview.noChat')" :disabled="!p.chat" @click.stop="p.chat && threads.show(p.chat)"><MessageSquare /></UiIconButton>
      </span>
    </span>
  </div>

  <p v-if="load" class="m-note m-small m-quiet" role="status">{{ load.join(' · ') }}</p>

  <template v-if="open_.length">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('teamUI.side.open_') }}</h3><span class="tabular">{{ open_.length }}</span></div>
    <button v-for="x in open_" :key="x.phase + x.g.id" type="button" class="m-row m-row--end0 is-two" :title="x.g.title" @click="openFinding(x)">
      <UiRipenessDot :status="x.g.status === 'deferred' ? 'waiting' : 'error'" />
      <span class="m-row__m"><span class="m-row__t tp__n"><span class="m-cut">{{ graphTitle(x.g.title) }}</span></span><span class="m-row__s">{{ [t('orchestrator.overview.severity.' + x.g.severity), x.g.status === 'deferred' ? t('orchestrator.overview.findingState.deferred') : '', personaName(run.personas.find(p => p.id === x.g.reports[0]?.persona))].filter(Boolean).join(' · ') }}</span></span>
    </button>
  </template>

  <div class="m-gap" />
  <div class="m-head"><h3>{{ t('teamUI.side.made') }}</h3></div>
  <p v-if="!files && !commits && !data.shots.length" class="m-note">{{ t(run.phases.some(p => p.status !== 'pending') ? 'teamUI.side.none' : 'teamUI.side.nothing') }}</p>
  <template v-else>
    <button type="button" class="m-row m-row--flat" @click="openChanges(run)"><span>{{ t('teamUI.made.changed') }}</span><span class="m-row__e tabular">{{ files }}</span></button>
    <div v-if="commits" class="m-row m-row--flat"><span>{{ t('teamUI.made.commits') }}</span><span class="m-row__e tabular">{{ commits }}</span></div>
    <button v-if="data.shots.length" type="button" class="m-row m-row--flat" @click="look('made')"><span>{{ t('teamUI.made.pictures') }}</span><span class="m-row__e tabular">{{ data.shots.length }}</span></button>
  </template>

  <div class="m-gap" />
  <div class="m-head"><h3>{{ t('teamUI.side.numbers') }}</h3><span class="m-head__e"><UiButton variant="ghost" size="sm" class="tp__look" @click="look(ui.look === 'time' ? 'graph' : 'time')">{{ t(ui.look === 'time' ? 'teamUI.look.graph' : 'teamUI.look.time') }}</UiButton></span></div>
  <div v-for="n in numbers" :key="n[0]" class="m-kv tabular"><span>{{ n[0] }}</span><span>{{ n[1] }}</span></div>
  <p class="m-note m-small m-quiet">{{ t('runUI.updated', { time: shortAgo(run.updatedAt, now) }) }}</p>
</template>

<style scoped>
.tp__n { color: var(--fg); }
.tp__p { cursor: pointer; }
.tp__p .m-row__rest { display: grid; }
.tp__p .m-row__rest :deep(svg) { width: 16px; height: 16px; }
.tp__p:is(:hover, :focus-within) .m-row__rest { display: none; }
.tp__look { margin-right: -8px; }
</style>
