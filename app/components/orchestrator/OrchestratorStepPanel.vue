<script setup lang="ts">
import type { RunData } from '~/composables/runWorkspace'
import { stepDot, useStepWords } from '~/composables/runStepWords'
import type { Step } from '~/utils/runSteps'
import { graphNote, graphTitle } from '~/utils/runGraph'
import { ranOn, stepFacts, stepFresh, stepNow, stepNumbers, stepWait } from '~/utils/runStepDetail'
import { formatDuration, useNow } from '~/utils/time'
import { formatLocale } from '~/i18n'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'

/** Everything the record holds about one step (`utils/runStepDetail.ts`): who, what it does now, its task and report, what is proven, what it changed, what it leads to. */
const props = defineProps<{ data: RunData; step: Step }>()
const orch = useOrchestrator()
const threads = useThreads()
const now = useNow(5000)
const { t, lookup, personaName, phaseName, modelText, strictnessText, doer, fullTitle, doing, reason } = useStepWords(() => props.data)
const run = computed(() => props.data.run)
const ui = runView(run.value)
const steps = computed(() => props.data.steps)
const facts = computed(() => stepFacts(props.data, props.step))
const phase = computed(() => facts.value.phase)
const task = computed(() => facts.value.task)
const isReview = computed(() => facts.value.isReview)

/* ---------- who ---------- */
const owner = computed(() => run.value.personas.find(p => p.id === doer(props.step)))
const model = computed(() => {
  if (!owner.value) return ''
  const on = ranOn(owner.value, task.value)
  return modelText(on.agent, on.model, run.value.projectPath)
})
const chat = computed(() => { const id = owner.value && run.value.chats[owner.value.id]; return id && threads.byId(id) ? id : null })
const under = computed(() => [phaseName(phase.value), props.step.round > 1 ? t('teamUI.side.round', { n: props.step.round }) : ''].filter(Boolean).join(' · '))

/* ---------- now ---------- */
const decision = computed(() => facts.value.decision)
const wait = computed(() => stepWait(run.value, facts.value, props.step, lookup))
const current = computed(() => stepNow(run.value, props.step, decision.value, lookup, { doing, reason }))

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
const side = (id: string) => {
  const g = props.data.groups.find(x => x.some(s => s.id === id))
  return g && g.length > 1 ? `, ${t(g.at(-1)!.id === id ? 'runUI.after' : 'runUI.before').toLocaleLowerCase()}` : ''
}

/* ---------- around it ---------- */
const sides = computed(() => [{ id: 'before', title: t('teamUI.side.before'), list: facts.value.before }, { id: 'after', title: t('teamUI.side.after'), list: facts.value.after }].filter(x => x.list.length))
const who = (s: Step) => {
  const p = s.kind === 'review' || s.kind === 'again' ? undefined : run.value.personas.find(x => x.id === doer(s))
  return p ? personaName(p) : ''
}

/* ---------- numbers ---------- */
const numbers = computed(() => {
  void now.value
  return stepNumbers(props.data, props.step, task.value, {
    t: lookup, formatDuration, clock: at => new Date(at).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' }),
  })
})
const fresh = computed(() => stepFresh(props.data.projection.live, props.step, lookup,
  at => new Date(at).toLocaleString(formatLocale(), { dateStyle: 'short', timeStyle: 'short' })))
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
    <UiButton v-if="chat && facts.begun" @click="threads.show(chat)">{{ t('runUI.chat') }}</UiButton>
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

  <template v-if="facts.shots.length">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('teamUI.made.pictures') }}</h3><span class="tabular">{{ facts.shots.length }}</span></div>
    <div class="sd__pics">
      <figure v-for="s in facts.shots" :key="s.id"><OrchestratorThumb :run="run" :shot="s" @open="ui.shot = s.id" /><figcaption class="m-small m-second m-cut" :title="s.title">{{ s.title }}{{ side(s.id) }}</figcaption></figure>
    </div>
  </template>

  <OrchestratorFindings v-if="phase && facts.findings.length" :run="run" :phase="phase" :findings="facts.findings" />

  <template v-if="facts.brief">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t(step.kind === 'goal' ? 'orchestrator.overview.goal' : 'runUI.task') }}</h3></div>
    <p class="m-note sd__text selectable">{{ facts.brief }}</p>
  </template>
  <template v-if="facts.report">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t(step.kind === 'goal' ? 'orchestrator.overview.summary' : 'orchestrator.overview.report') }}</h3></div>
    <div class="m-note sd__md"><ChatMarkdown :text="facts.report" :base="run.projectPath" /></div>
  </template>
  <OrchestratorDone :run="run" :decisions="facts.decided" />

  <OrchestratorChecks v-if="phase && facts.checks" :run="run" :phase="phase" :only="facts.checks.only" />
  <template v-if="step.kind === 'close' && phase?.closure?.exception">
    <div class="m-gap" />
    <div class="m-head"><h3 class="is-wait">{{ t('runUI.exception') }}</h3></div>
    <p class="m-note selectable">{{ graphNote(phase.closure.exception) }}</p>
  </template>
  <template v-if="phase?.delivery?.ci && step.kind === 'close'"><div class="m-gap" /><OrchestratorCiWait :delivery="phase.delivery" /></template>

  <OrchestratorFiles v-if="phase" :run="run" :phase="phase.id" :task="task?.id" :changes="facts.changes" />
  <div v-if="facts.commit" class="m-kv"><span>{{ t('graphUI.kind.commit') }}</span><span class="m-mono" :title="facts.commit.head">{{ facts.commit.head!.slice(0, 10) }} · {{ facts.commit.branch }}</span></div>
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
    <p v-if="facts.critical" class="m-note m-small m-quiet">{{ t('graphUI.inspect.critical') }}</p>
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
