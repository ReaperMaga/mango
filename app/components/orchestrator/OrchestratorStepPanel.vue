<script setup lang="ts">
import type { RunData } from '~/composables/runWorkspace'
import { stepDot, useStepWords } from '~/composables/runStepWords'
import { formatTokens } from '~/agents/context'
import type { Step } from '~/utils/runSteps'
import { inspectRunNode } from '~/utils/runGraphInspector'
import { graphNote, graphTitle, taskWait } from '~/utils/runGraph'
import { redactCredentials } from '~/utils/runRedaction'
import { changeSnapshot } from '~/utils/runWorkspace'
import { formatCost, withFindingTitles } from '~/utils/orchestratorView'
import { findingsOf, MAX_CHECKS } from '~/utils/orchestration'
import { formatDuration, useNow } from '~/utils/time'
import { formatLocale } from '~/i18n'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'

/** Everything the record holds about one step: who, what it does now, its task and report, what is proven, what it changed, what it leads to. */
const props = defineProps<{ data: RunData; step: Step }>()
const orch = useOrchestrator()
const threads = useThreads()
const now = useNow(5000)
const { t, personaName, phaseName, modelText, strictnessText, doer, fullTitle, doing, reason } = useStepWords(() => props.data)
const run = computed(() => props.data.run)
const ui = runView(run.value)
const steps = computed(() => props.data.steps)
const phase = computed(() => run.value.phases.find(p => p.id === props.step.phase))
const task = computed(() => phase.value?.tasks?.find(x => x.id === props.step.task))
const round = computed(() => (props.step.round ? phase.value?.rounds[props.step.round - 1] : undefined))
const isReview = computed(() => props.step.kind === 'review' || props.step.kind === 'again')
const review = computed(() => (isReview.value ? round.value?.reviews.find(r => r.persona === props.step.who) : undefined))
const begun = computed(() => !['plan', 'hold', 'skip'].includes(props.step.state))

/* ---------- who ---------- */
const owner = computed(() => run.value.personas.find(p => p.id === doer(props.step)))
/** What a task was given to run on, which can differ from what the persona has now. */
const model = computed(() => {
  const o = owner.value
  if (!o) return ''
  const on = task.value?.assigned
  return on ? modelText(on.agent, on.model, run.value.projectPath) : modelText(o.agent, o.model, run.value.projectPath)
})
const chat = computed(() => { const id = owner.value && run.value.chats[owner.value.id]; return id && threads.byId(id) ? id : null })
const under = computed(() => [phaseName(phase.value), props.step.round > 1 ? t('teamUI.side.round', { n: props.step.round }) : ''].filter(Boolean).join(' · '))

/* ---------- now ---------- */
const wait = computed(() => {
  const x = task.value
  const w = phase.value && x && props.step.state === 'hold' ? taskWait(run.value, phase.value, x) : null
  if (!w?.holder) return null
  const key = w.key === 'waitFiles' ? (w.label ? 'heldFiles' : 'heldFilesOverlap') : w.key === 'waitResource' ? (w.label ? 'heldResource' : 'heldResourceAny') : 'heldDependency'
  const [before = '', after = ''] = t('runUI.' + key, { task: '\u0000', label: w.label ?? '' }).split('\u0000')
  return { before, holder: w.holder, after }
})
const current = computed(() => {
  const s = props.step
  if (s.state === 'run') return { text: doing(s), tone: '' }
  // Resume alone does not get past a goal that is not met: why, and what helps, say it below.
  if (s.id === 'end' && run.value.outcome?.kind === 'incomplete') return null
  if (s.state === 'rest') return { text: s.incomplete ? t('orchestrator.overview.incompleteReview') : t(run.value.status === 'paused' ? 'teamUI.side.paused' : 'graphUI.status.' + (s.status ?? 'paused')), tone: '' }
  if (s.state === 'hold') return { text: reason(s) || t('graphUI.status.' + (s.status ?? 'waiting')), tone: '' }
  if (s.state === 'wait' && !decision.value) return { text: reason(s) || t('runUI.waitDecision'), tone: 'is-wait' }
  if (s.state === 'fail' && !isReview.value && s.id !== 'end') return { text: reason(s) || t('graphUI.status.' + (s.status === 'incomplete' ? 'incomplete' : 'failed')), tone: 'is-fail' }
  if (s.state === 'skip') return { text: t('graphUI.status.skipped'), tone: '' }
  if (s.status === 'unverified' || s.status === 'accepted-exception') return { text: t('graphUI.status.' + s.status), tone: 'is-wait' }
  return null
})
const decision = computed(() => run.value.decisions?.find(d => d.status === 'pending' && d.id === props.step.decision))
const decided = computed(() => (run.value.decisions ?? []).filter(d => d.status === 'answered' &&
  (d.id === props.step.decision || props.step.task && d.task === props.step.task || props.step.kind === 'plan' && d.kind === 'plan' || props.step.kind === 'close' && d.phase === props.step.phase && !d.task)))

/* A worker's changes that would not go together with the others'. */
const conflict = computed(() => task.value?.integration === 'conflict')
const resolution = ref('')
const resolving = ref(false)
const problem = ref('')
async function resolve() {
  if (resolving.value || !task.value || !phase.value) return
  resolving.value = true
  problem.value = ''
  try {
    const changes = await orch.resolveWorkspace(run.value.id, phase.value.id, task.value.id, resolution.value || undefined)
    if (!changes) problem.value = t('runUI.stale')
    resolution.value = changes?.current ?? ''
  } catch (e) { problem.value = String(e); resolution.value = '' } finally { resolving.value = false }
}

/* ---------- what is recorded ---------- */
const shots = computed(() => {
  const own = props.data.taken.get(props.step.id) ?? []
  return own.length || !isReview.value ? own : before.value.flatMap(s => props.data.taken.get(s.id) ?? [])
})
const side = (id: string) => {
  const g = props.data.groups.find(x => x.some(s => s.id === id))
  return g && g.length > 1 ? `, ${t(g.at(-1)!.id === id ? 'runUI.after' : 'runUI.before').toLocaleLowerCase()}` : ''
}
const findings = computed(() => {
  const ph = phase.value
  if (review.value) return review.value.findings.map(finding => ({ persona: review.value!.persona, finding }))
  if (!ph || !props.step.findings.length) return []
  const ids = new Set(props.step.findings.map(f => f.id))
  return ph.rounds.flatMap(r => r.reviews.flatMap(v => v.findings.filter(f => ids.has(f.id)).map(finding => ({ persona: v.persona, finding }))))
})
/** The sanitized detail of the bookkeeping this step stands for, where nothing better is recorded. */
const entries = computed(() => {
  const seen = new Set<string>()
  return props.step.nodes.flatMap(id => inspectRunNode(run.value, props.data.projection.graph, id)?.entries ?? [])
    .filter(e => { const k = e.kind + e.text; return !seen.has(k) && !!seen.add(k) })
})
const generic = computed(() => ['split', 'steer', 'publish', 'repair', 'question', 'wrap', 'plan', 'checks', 'close'].includes(props.step.kind))
const brief = computed(() => task.value ? redactCredentials(task.value.brief || task.value.title)
  : props.step.kind === 'goal' ? redactCredentials(run.value.goal)
    : generic.value && props.step.kind !== 'close' && !decision.value && !decided.value.length ? entries.value.filter(e => e.kind === 'brief' || e.kind === 'scope').map(e => e.text).join('\n') : '')
const report = computed(() => {
  const p = phase.value
  const text = task.value ? task.value.report : review.value ? review.value.summary
    : props.step.kind === 'fix' ? round.value?.fixed && withFindingTitles(round.value.fixed, findingsOf(p!))
      : props.step.kind === 'join' ? p?.summary : props.step.kind === 'early' ? p?.earlyReview?.notes
        : props.step.kind === 'goal' ? run.value.summary
          : props.step.kind === 'close' ? p?.delivery?.validation : entries.value.filter(e => e.kind === 'report').map(e => e.text).join('\n\n')
  return text ? redactCredentials(text) : ''
})
const changes = computed(() => {
  const p = phase.value
  if (!p || isReview.value) return undefined
  if (task.value) return task.value.changes ?? undefined
  return ['join', 'fix', 'close'].includes(props.step.kind) && begun.value ? changeSnapshot(p)?.changes : undefined
})
const commit = computed(() => (props.step.kind === 'close' && phase.value?.delivery?.head && phase.value.delivery.head !== phase.value.delivery.start ? phase.value.delivery : null))

/* ---------- around it ---------- */
const mine = computed(() => steps.value.phases.find(p => p.id === props.step.phase))
const before = computed(() => (mine.value?.edges ?? []).filter(e => e[1] === props.step.id).flatMap(e => steps.value.all.get(e[0]) ?? []))
const after = computed(() => (mine.value?.edges ?? []).filter(e => e[0] === props.step.id).flatMap(e => steps.value.all.get(e[1]) ?? []))
const sides = computed(() => [{ id: 'before', title: t('teamUI.side.before'), list: before.value }, { id: 'after', title: t('teamUI.side.after'), list: after.value }].filter(x => x.list.length))
const who = (s: Step) => {
  const p = s.kind === 'review' || s.kind === 'again' ? undefined : run.value.personas.find(x => x.id === doer(s))
  return p ? personaName(p) : ''
}

/* ---------- numbers ---------- */
const numbers = computed(() => {
  const s = props.step
  const checks = s.id === 'end' ? run.value.checks : 0
  if (!s.startedAt && !s.ms && !s.tokens && !checks) return []
  void now.value
  const ids = new Set(s.nodes)
  const waits = new Map<string, number>()
  for (const r of props.data.projection.timings.intervals) if (r.wait && ids.has(r.nodeId) && r.durationMs >= 1000) waits.set(r.wait, (waits.get(r.wait) ?? 0) + r.durationMs)
  return [
    [t('graphUI.metric.startedAt'), s.startedAt ? new Date(s.startedAt).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' }) : ''],
    [t(s.state === 'run' ? 'teamUI.side.running' : 'teamUI.side.took'), s.ms !== null && s.ms >= 1000 ? formatDuration(s.ms) : ''],
    ...[...waits].map(([k, ms]) => [t('graphUI.wait.' + k), formatDuration(ms)]),
    [t('graphUI.metric.tokens'), s.tokens ? formatTokens(s.tokens) : ''],
    [t('orchestrator.overview.cost'), formatCost(s.cost) ?? ''],
    [t('graphUI.attempts'), s.earlier ? String(s.earlier + 1) : ''],
    [t('teamUI.goalCheck'), checks ? t('graphUI.detail.checkOf', { n: checks, max: MAX_CHECKS }) : ''],
    [t('teamUI.side.branch'), task.value?.workspace ? `${task.value.workspace.branch} · ${task.value.workspace.head.slice(0, 8)}` : ''],
  ].filter(n => n[1]) as [string, string][]
})
const critical = computed(() => props.step.nodes.some(id => props.data.projection.live.criticalPath?.nodeIds.includes(id)))
const fresh = computed(() => {
  const l = props.data.projection.live
  if (l.freshness === 'remote-stale') return l.observedAt ? t('graphUI.inspect.stale', { at: new Date(l.observedAt).toLocaleString(formatLocale(), { dateStyle: 'short', timeStyle: 'short' }) }) : t('graphUI.inspect.staleUnknown')
  return props.step.reason?.code === 'missing-history' ? t('graphUI.inspect.partial') : ''
})
</script>

<template>
  <div class="m-row m-row--end0" :class="{ 'is-two': under }">
    <UiRipenessDot :status="stepDot(step.state)" />
    <span class="m-row__m"><span class="sd__h m-name">{{ fullTitle(step) }}</span><span v-if="under" class="m-row__s">{{ under }}</span></span>
  </div>
  <div v-if="owner" class="m-row">
    <UiAgentIcon :agent="task?.assigned?.agent ?? owner.agent" />
    <span class="m-row__t"><span v-if="!isReview" class="sd__h m-cut">{{ personaName(owner) }}</span><span class="m-cut" :class="isReview ? 'sd__h' : 'm-quiet'">{{ model }}</span></span>
    <span class="m-row__e">{{ strictnessText(owner) }}</span>
  </div>
  <div v-if="chat || canFeedback(run)" class="m-acts sd__acts">
    <UiButton v-if="chat && begun" @click="threads.show(chat)">{{ t('runUI.chat') }}</UiButton>
    <UiButton v-if="canFeedback(run)" @click="feedback(run, { phase: step.phase ?? undefined, task: step.task ?? undefined })">{{ t('teamUI.side.comment') }}</UiButton>
  </div>
  <p v-if="fresh" class="m-note m-small is-wait">{{ fresh }}</p>

  <template v-if="current || conflict || task?.resolvedTree && task.integration === 'pending'">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('orchestrator.overview.now') }}</h3></div>
    <template v-if="conflict">
      <p class="m-note is-wait">{{ t('runUI.resolveHint') }}</p>
      <div class="m-acts sd__acts sd__wrap">
        <UiButton size="sm" @click="openChanges(run, { phase: phase!.id, task: task!.id })">{{ t('runUI.proposal') }}</UiButton>
        <UiButton size="sm" @click="openChanges(run, { phase: phase!.id })">{{ t('runUI.integrated') }}</UiButton>
        <template v-if="run.status === 'paused' && !run.archived && !orch.drivenElsewhere(run.id)">
          <UiButton size="sm" :variant="resolution ? 'primary' : 'secondary'" :loading="resolving" @click="resolve">{{ t(resolution ? 'runUI.acceptFiles' : 'runUI.inspectFiles') }}</UiButton>
          <UiButton v-if="resolution" size="sm" variant="ghost" :disabled="resolving" @click="resolution = ''">{{ t('common.actions.cancel') }}</UiButton>
        </template>
      </div>
      <p v-if="resolution" class="m-note">{{ t('runUI.resolveCheck') }} <code class="m-c">{{ resolution.slice(0, 12) }}</code></p>
      <p v-if="problem" class="m-note is-fail" role="alert">{{ problem }}</p>
    </template>
    <p v-else-if="task?.resolvedTree && task.integration === 'pending'" class="m-note">{{ t('runUI.resolvePending') }}</p>
    <p v-else-if="wait" class="m-note">{{ wait.before }}<button type="button" class="sd__link" @click="selectTask(run, steps, wait.holder.task)">{{ graphTitle(wait.holder.title) }}</button>{{ wait.after }}</p>
    <p v-else-if="current" class="m-note" :class="current.tone">{{ current.text }}</p>
  </template>

  <template v-if="decision && decision.kind !== 'plan'">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('teamUI.side.question') }}</h3></div>
    <div class="sd__q"><OrchestratorDecision :run="run" :decision="decision" @jump="phase && selectPhase(run, phase.id)" /></div>
  </template>

  <OrchestratorOutcome v-if="step.id === 'end'" :data="data" />

  <template v-if="shots.length">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('teamUI.made.pictures') }}</h3><span class="tabular">{{ shots.length }}</span></div>
    <div class="sd__pics">
      <figure v-for="s in shots" :key="s.id"><OrchestratorThumb :run="run" :shot="s" @open="ui.shot = s.id" /><figcaption class="m-small m-second m-cut" :title="s.title">{{ s.title }}{{ side(s.id) }}</figcaption></figure>
    </div>
  </template>

  <OrchestratorFindings v-if="phase && findings.length" :run="run" :phase="phase" :findings="findings" />

  <template v-if="brief">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t(step.kind === 'goal' ? 'orchestrator.overview.goal' : 'runUI.task') }}</h3></div>
    <p class="m-note sd__text selectable">{{ brief }}</p>
  </template>
  <template v-if="report">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t(step.kind === 'goal' ? 'orchestrator.overview.summary' : 'orchestrator.overview.report') }}</h3></div>
    <div class="m-note sd__md"><ChatMarkdown :text="report" :base="run.projectPath" /></div>
  </template>
  <OrchestratorDone :run="run" :decisions="decided" />

  <OrchestratorChecks v-if="phase && (step.kind === 'close' || step.kind === 'checks' || task?.criteria?.length)" :run="run" :phase="phase" :only="task ? task.criteria : undefined" />
  <template v-if="step.kind === 'close' && phase?.closure?.exception">
    <div class="m-gap" />
    <div class="m-head"><h3 class="is-wait">{{ t('runUI.exception') }}</h3></div>
    <p class="m-note selectable">{{ graphNote(phase.closure.exception) }}</p>
  </template>
  <template v-if="phase?.delivery?.ci && step.kind === 'close'"><div class="m-gap" /><OrchestratorCiWait :delivery="phase.delivery" /></template>

  <OrchestratorFiles v-if="phase" :run="run" :phase="phase.id" :task="task?.id" :changes="changes" />
  <div v-if="commit" class="m-kv"><span>{{ t('graphUI.kind.commit') }}</span><span class="m-mono" :title="commit.head">{{ commit.head!.slice(0, 10) }} · {{ commit.branch }}</span></div>
  <template v-if="task && (task.reads?.length || task.writes?.length)">
    <template v-for="field in (['reads', 'writes'] as const)" :key="field">
      <template v-if="task[field]?.length">
        <div class="m-gap" />
        <div class="m-head"><h3>{{ t('runUI.' + field) }}</h3><span class="tabular">{{ task[field]!.length }}</span></div>
        <button v-for="path in task[field]" :key="path" type="button" class="m-row m-row--flat m-row--end0" :title="path" @click="openChanges(run, { phase: phase!.id, task: task.id, path })"><span class="m-cut m-mono">{{ path }}</span></button>
      </template>
    </template>
  </template>

  <template v-for="x in sides" :key="x.id">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ x.title }}</h3></div>
    <button v-for="s in x.list" :key="s.id" type="button" class="m-row" @click="selectStep(run, s.id, { reveal: true })"><UiRipenessDot :status="stepDot(s.state)" /><span class="m-cut">{{ fullTitle(s) }}</span><span class="m-row__e">{{ who(s) }}</span></button>
  </template>

  <template v-if="numbers.length">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('teamUI.side.numbers') }}</h3></div>
    <div v-for="n in numbers" :key="n[0]" class="m-kv tabular"><span>{{ n[0] }}</span><span :title="n[1]">{{ n[1] }}</span></div>
    <p v-if="critical" class="m-note m-small m-quiet">{{ t('graphUI.inspect.critical') }}</p>
  </template>
</template>

<style scoped>
.sd__h { color: var(--fg); overflow-wrap: anywhere; }
.sd__acts { padding: 8px 0 0; }
.sd__wrap { flex-wrap: wrap; padding-top: 4px; }
.sd__link { color: var(--fg); text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; text-align: left; }
.sd__q { padding: 4px 8px; }
.sd__text { margin: 0; white-space: pre-wrap; }
.sd__md :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
.sd__pics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding: 4px 8px; }
.sd__pics figure { min-width: 0; margin: 0; }
.sd__pics :deep(.thumb) { width: 100%; }
.sd__pics figcaption { padding-top: 4px; }
</style>
