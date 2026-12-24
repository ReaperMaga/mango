<script setup lang="ts">
import { ArrowUp, ChevronDown, Ellipsis, FileText, X } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { Decision, DecisionAction, FeedbackItem } from '~/types/orchestration'
import type { ThreadStatus } from '~/types/chat'
import { useRunAsk } from '~/composables/runAsk'
import { runView, selectStep, TO_MANGO, TO_TEAM, type RunData, type RunLook } from '~/composables/runWorkspace'
import { useStepWords } from '~/composables/runStepWords'
import { firstQuestion, phaseStepId, type Step } from '~/utils/runSteps'
import { canRecheck, leadOf } from '~/utils/orchestration'
import { askTarget } from '~/utils/runWorkspace'
import { closureHolds } from '~/utils/runDecisions'
import {
  closureWait, followUpNeeded, followUpQueued, formatCost, resumable, reviewCap, reviewLimitPhase, reviewRequired, runOutcomeView, runRipeness, runState, runTone,
} from '~/utils/orchestratorView'
import { redactCredentials } from '~/utils/runRedaction'
import { formatDuration } from '~/utils/time'
import { formatLocale } from '~/i18n'
import { comboLabel } from '~/utils/shortcuts'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'

/**
 * Under every view of a run: where it is and the one thing to do about it, then the box that writes to the team. A
 * question waits here with its answers; Ask Mango is one more recipient, and only the person sees what it says.
 */
const props = defineProps<{ data: RunData; archived: boolean; note: string | null; menu: MenuItem[] }>()
const emit = defineEmits<{ back: []; newRun: [] }>()
const orch = useOrchestrator()
const threads = useThreads()
const { t, personaName, who, title, stateText } = useStepWords(() => props.data)
const run = computed(() => props.data.run)
const ui = runView(run.value)
const asking = useRunAsk(() => props.data)

const elsewhere = computed(() => orch.drivenElsewhere(run.value.id))
const inEnvironment = computed(() => orch.drivenByEnvironment(run.value.id))
/** This computer may say something to the run: it drives it, or the environment's coordinator takes it. */
const mine = computed(() => !props.archived && (!elsewhere.value || inEnvironment.value))
const stats = computed(() => orch.statsOf(run.value.id))
const state = computed(() => runState(run.value, stats.value, !!orch.pausing[run.value.id]))
const lead = computed(() => personaName(leadOf(run.value)))

/* ---------- the strip ---------- */
const looks = computed(() => [
  { value: 'graph' as const, label: t('teamUI.look.graph') },
  { value: 'time' as const, label: t('teamUI.look.time') },
  { value: 'made' as const, label: t('teamUI.look.made') },
])
/** A first plan to approve: there is nothing to look at but the plan. */
const unstarted = computed(() => question.value?.kind === 'plan' && run.value.phases.every(p => p.status === 'pending'))
const lookItems = computed<MenuItem[]>(() => looks.value.map(l => ({ label: l.label, check: 'radio', checked: l.value === ui.look, onSelect: () => { ui.look = l.value } })))
const question = computed(() => (run.value.archived ? null : firstQuestion(run.value)))
const prompts = computed(() => (props.archived ? [] : teamPrompts(run.value)))
const time = computed(() => stats.value && stats.value.activeMs >= 1000 ? formatDuration(stats.value.activeMs) : '')

const phaseOf = (d: Decision) => run.value.phases.find(p => p.id === d.phase)
const cap = computed(() => question.value?.kind === 'closure' && phaseOf(question.value) ? reviewCap(run.value, phaseOf(question.value)!) : null)
const canSign = computed(() => {
  const d = question.value
  const p = d?.kind === 'closure' ? phaseOf(d) : undefined
  return !!p && !reviewRequired(run.value, p) && !closureHolds(run.value, p, true).length
})
const next = computed(() => stats.value?.job ?? null)
const canResume = computed(() => resumable(run.value, next.value))
/** A raised review limit gave a run that waited only on closure decisions work again: it can go on instead of an answer. */
const canGoOn = computed(() => closureWait(run.value) && canResume.value)
const notMet = computed(() => !question.value && run.value.status !== 'running' && run.value.outcome?.kind === 'incomplete' && !followUpQueued(run.value))
/** What Resume does and spends, before it is pressed. */
const resumeHint = computed(() => {
  if (followUpNeeded(run.value)) return canRecheck(run.value) ? t('runUI.recheckHint') : t('runUI.reviseHint')
  if (!canResume.value) return reviewLimitPhase(run.value) ? t('runUI.reviewLimitHint') : t('runUI.resumeHeld')
  if (followUpQueued(run.value)) return t('runUI.followUpQueued')
  return runOutcomeView(run.value, next.value)?.checkOnResume ? t('runUI.checkQuota', { lead: lead.value }) : t('orchestrator.overview.resume')
})

/** `short` is what it says where the whole line does not fit. */
interface Strip { dot: ThreadStatus | 'idle'; text: string; short?: string; more: string; tone?: string; wrap?: boolean }
const strip = computed<Strip>(() => {
  const o = run.value
  if (props.archived) return { dot: runRipeness(state.value), text: t('orchestrator.history.viewing'), more: stateText(state.value) }
  const d = question.value
  if (d?.kind === 'plan') {
    const tasks = o.phases.reduce((n, p) => n + (p.tasks?.length ?? 0), 0)
    return { dot: 'waiting', text: t('teamUI.planReady'), more: [t('teamUI.phases', { n: o.phases.length }, o.phases.length), tasks ? t('teamUI.tasks', { n: tasks }, tasks) : ''].filter(Boolean).join(', ') }
  }
  if (d) return { dot: 'waiting', text: redactCredentials(d.persona ? `${who(d.persona)}: ${d.question}` : d.question), more: '', wrap: true }
  if (prompts.value.length) return { dot: 'waiting', text: t(prompts.value[0]!.kind === 'approval' ? 'teamUI.asksPermission' : 'teamUI.asks', { name: personaName(prompts.value[0]!.person) }), more: '' }
  if (notMet.value) return { dot: 'error', text: t('teamUI.notMet'), more: '' }
  if (o.status === 'done') return { dot: runRipeness(state.value), text: stateText(state.value), more: [time.value, stats.value && formatCost(stats.value.costUsd)].filter(Boolean).join(' · ') }
  const p = props.data.steps.phases.find(x => ['run', 'rest', 'wait', 'fail'].includes(x.state))
  if (o.status === 'paused' && p) return { dot: 'idle', text: t('teamUI.pausedAt', { n: p.index + 1, total: o.phases.length }), short: stateText(state.value), more: time.value }
  const at = p && state.value.key === 'phase' ? t('shell.sidebar.phase', { n: p.index + 1, total: o.phases.length }) : undefined
  const fix = p?.layers.flat().find(s => s.kind === 'fix' && s.state === 'run')
  if (p && fix?.findings.length) return { dot: 'running', text: t('teamUI.phaseDoing', { n: p.index + 1, total: o.phases.length, doing: t('teamUI.fixingLow', { n: fix.findings.length }, fix.findings.length) }), short: at, more: time.value }
  const tasks = p?.layers.flat().filter(s => s.kind === 'task' && s.state === 'run').length
  if (p && tasks) return { dot: 'running', text: t('teamUI.phaseDoing', { n: p.index + 1, total: o.phases.length, doing: t('teamUI.tasksRunning', { n: tasks, total: p.tasks }) }), short: at, more: time.value }
  return { dot: runRipeness(state.value), text: stateText(state.value), short: at, more: time.value, tone: runTone(state.value) === 'error' ? 'is-fail' : undefined }
})
const retryAt = computed(() => run.value.status === 'running' && run.value.unattended?.retryAt
  ? t('runUI.retryAt', { time: new Date(run.value.unattended.retryAt).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' }) }) : '')
/** Why it waits: the agent's, git's or GitHub's own words. */
const waitingFor = computed(() => retryAt.value ? redactCredentials(run.value.unattended?.waiting ?? '').split('\n')[0]!.slice(0, 200) : '')
/** A run driven elsewhere shows its last saved copy: say so once that copy may lag behind. */
const stale = computed(() => {
  const live = props.data.projection.live
  if (props.archived || live.freshness !== 'remote-stale') return ''
  return live.observedAt ? t('graphUI.inspect.stale', { at: new Date(live.observedAt).toLocaleString(formatLocale(), { dateStyle: 'short', timeStyle: 'short' }) }) : t('graphUI.inspect.staleUnknown')
})
const under = computed(() => [props.note, retryAt.value, waitingFor.value, elsewhere.value ? t(inEnvironment.value ? 'orchestrator.overview.inEnvironment' : 'orchestrator.overview.elsewhere') : '', stale.value].filter(Boolean).join(' · '))

/** Show what the strip talks about: the step under way, the question, or the end. */
function showNow() {
  const steps = props.data.steps
  const all = [...steps.all.values()]
  const d = question.value
  const at = (d && (all.find(s => s.decision === d.id) ?? all.find(s => s.kind === 'plan' && d.kind === 'plan')))
    || all.find(s => s.state === 'wait') || all.find(s => s.state === 'run')
    || (notMet.value || run.value.status === 'done' ? steps.end : all.find(s => s.state === 'fail' || s.state === 'rest')) || steps.end
  const phase = d?.phase && !(at as Step | undefined)?.decision ? phaseStepId(d.phase) : at?.id
  if (phase) selectStep(run.value, phase, { reveal: true })
}

/* ---------- acting on it ---------- */
const acting = ref(false)
const error = ref('')
const said = ref('')
async function act(fn: () => Promise<unknown> | unknown) {
  if (acting.value) return
  acting.value = true
  error.value = ''
  try { await fn() } catch (e) { error.value = String(e) } finally { acting.value = false }
}
const waiting = ref('')
watch(() => question.value && question.value.id + question.value.revision, () => { waiting.value = '' })
function respond(action: DecisionAction, words = '') {
  const d = question.value
  if (!d) return
  return act(async () => {
    if (!await orch.answer(run.value.id, d.id, d.revision, words, action, ui.files)) { error.value = t('runUI.stale'); return }
    if (inEnvironment.value) waiting.value = t('runUI.awaitSync')
    ui.text = ''
    ui.files = []
  })
}
function addPhase() {
  ui.to = ''
  ui.text ||= t('teamUI.addPhaseFor') + ' '
  ui.focus++
}

/* ---------- the message ---------- */
const box = ref<{ focus(): void }>()
watch(() => ui.focus, () => nextTick(() => box.value?.focus()))
const busy = ref(false)
const sending = ref(false)
const isPrivate = computed(() => ui.to === TO_MANGO)
const canSay = computed(() => mine.value && orch.canMessage(run.value.id))
/** An answer in the person's own words: whatever is written while a question is in the strip. */
const answers = computed(() => !isPrivate.value && !!question.value && mine.value && run.value.format === 2 &&
  !(question.value.kind === 'closure' && cap.value === 'mandatoryCap') && !waiting.value)
const people = computed(() => (run.value.format === 2 ? run.value.personas.filter(p => p.role !== 'lead') : []))
const toItems = computed<MenuItem[]>(() => [
  ...(canSay.value ? [
    { label: lead.value, hint: t('teamUI.to.leadHint'), checked: !ui.to, onSelect: () => to('') },
    ...people.value.map(p => ({ label: personaName(p), hint: t(p.role === 'worker' ? 'teamUI.to.workerHint' : 'teamUI.to.reviewerHint'), checked: ui.to === p.id, onSelect: () => to(p.id) })),
    ...(people.value.length ? [{ label: t('runUI.announcement'), hint: t('teamUI.to.teamHint'), checked: ui.to === TO_TEAM, onSelect: () => to(TO_TEAM) }] : []),
  ] : []),
  { label: t('runUI.ask'), hint: t('teamUI.to.mangoHint'), checked: isPrivate.value, divider: canSay.value, onSelect: () => to(TO_MANGO) },
].map((i): MenuItem => ({ ...i, check: 'radio' })))
function to(id: string) {
  ui.to = id
  if (id === TO_MANGO) { useRunTool(); ui.about = '' }
  ui.focus++
}
/** Private answers are read in the Run tool window. */
function useRunTool() { selectStep(run.value, null); useWorkspaceTool() }
watch(canSay, ok => { if (!ok && ui.to !== TO_MANGO) ui.to = TO_MANGO; else if (ok && ui.to === TO_MANGO && !ui.transcript.length && !ui.text) ui.to = '' }, { immediate: true })
const toLabel = computed(() => isPrivate.value ? t('runUI.ask')
  : t('teamUI.to.label', { name: ui.to === TO_TEAM ? t('runUI.announcement') : ui.to ? who(ui.to) : answers.value && question.value?.persona ? who(question.value.persona) : t('teamUI.to.lead') }))
const canSteer = computed(() => run.value.status === 'running' && !ui.to && canSay.value)
const whenItems = computed<MenuItem[]>(() => [
  { label: t('teamUI.when.after'), hint: t('teamUI.when.afterHint'), check: 'radio', checked: !ui.now, onSelect: () => { ui.now = false } },
  { label: t('teamUI.when.now'), hint: t('teamUI.when.nowHint'), check: 'radio', checked: ui.now, onSelect: () => { ui.now = true } },
])
const about = computed(() => run.value.phases.flatMap(p => p.tasks ?? []).find(x => x.id === ui.about))
const placeholder = computed(() => {
  if (isPrivate.value) return t('teamUI.say.ask')
  const d = question.value
  if (d?.kind === 'plan') return t('teamUI.say.plan')
  if (answers.value) return t('teamUI.say.answer')
  if (notMet.value) return t('teamUI.say.instead')
  if (run.value.status === 'done') return t('teamUI.say.done')
  return t('teamUI.say.team')
})
/** What happens to it, once something is written. */
const hint = computed(() => {
  if (!ui.text.trim() && !ui.files.length) return ''
  if (isPrivate.value) return t(askTarget(asking.model.value).agent === 'opencode' ? 'runUI.quotaOpenCode' : 'runUI.quota') + (ui.transcript.length ? ' ' + t('runUI.modelHistory') : '')
  if (answers.value) return ''
  if (ui.files.length && canSteer.value && ui.now) return t('runUI.filesLater')
  if (ui.to) return t('runUI.direct')
  if (run.value.status === 'done') return t('orchestrator.messages.hintDone', { lead: lead.value })
  if (run.value.status !== 'running') return t('orchestrator.messages.hintPaused', { lead: lead.value })
  return ''
})

/** Marks on the attached pictures become review notes, each about its place on the picture. */
const marked = computed(() => ui.files.flatMap(f => {
  const shot = props.data.shots.find(s => s.file?.id === f.id)
  return shot && ui.marks[shot.id]?.length ? [{ shot, file: f, marks: ui.marks[shot.id]! }] : []
}))
const nMarks = computed(() => marked.value.reduce((n, m) => n + m.marks.length, 0))
async function sendMarks() {
  const items: FeedbackItem[] = marked.value.flatMap(({ shot, file, marks }) => marks.map(m => ({
    id: crypto.randomUUID(), text: m.text.trim() || ui.text.trim() || t('teamUI.lookHere'), status: 'open' as const, priority: 'normal' as const,
    phase: shot.phase, task: shot.task, attachments: [file], x: m.x, y: m.y, width: m.width, height: m.height,
    evidence: run.value.phases.find(p => p.id === shot.phase)?.evidence?.find(e => e.id === shot.id)?.id, revision: shot.revision?.toString(),
  })))
  if (!await orch.sendReview(run.value.id, items)) return false
  for (const m of marked.value) delete ui.marks[m.shot.id]
  return true
}
const wordy = computed(() => marked.value.map(({ shot, marks }) => [t('teamUI.onPicture', { name: shot.title }), ...marks.map((m, i) =>
  `${i + 1}. ${Math.round(m.x * 100)}% / ${Math.round(m.y * 100)}%, ${Math.round(m.width * 100)}% × ${Math.round(m.height * 100)}%: ${m.text.trim()}`)].join('\n')).join('\n'))

const ready = computed(() => (!!ui.text.trim() || nMarks.value > 0) && !busy.value && !sending.value && !ui.asking && !acting.value && (isPrivate.value || canSay.value || answers.value))
async function send(steer = ui.now) {
  if (!ready.value) return
  error.value = said.value = ''
  const body = ui.text
  if (isPrivate.value) {
    const scope = props.data.steps.all.get(ui.selected ?? '')?.phase ?? undefined
    const answer = asking.ask(body, ui.files, scope)
    useRunTool()
    if (await answer) {
      if (ui.text === body) { ui.text = ''; ui.files = [] }
    }
    return
  }
  const d = question.value
  if (answers.value && d && !ui.to) {
    await respond(d.kind === 'plan' || d.kind === 'closure' ? 'changes' : 'answer', body.trim())
    return
  }
  sending.value = true
  try {
    const review = nMarks.value > 0 && run.value.format === 2
    if (review && !await sendMarks()) { error.value = t('runUI.stale'); return }
    if (!body.trim() && review) { ui.files = []; return }
    const r = await orch.sendMessage(run.value.id, wordy.value && !review ? body + '\n\n' + wordy.value : body, {
      now: steer && canSteer.value, attachments: ui.files, recipient: ui.to || undefined, task: about.value?.id,
    })
    if ('error' in r) { error.value = r.error; return }
    if (ui.text === body) { ui.text = ''; ui.files = []; ui.about = '' }
    if (steer && canSteer.value && r.ok !== 'steered' && !inEnvironment.value) said.value = t('orchestrator.messages.saidNotSteered', { lead: lead.value })
  } catch (e) { error.value = String(e) } finally { sending.value = false }
}
const sendKey = comboLabel('Mod+Enter')
function useWorkspaceTool() { useWorkspace().openTool('run') }
const line = computed(() => error.value || ui.askError || said.value || waiting.value || hint.value)
</script>

<template>
  <OrchestratorComposer
    :key="String(isPrivate)"
    ref="box"
    v-model="ui.text"
    v-model:attachments="ui.files"
    v-model:busy="busy"
    :run="run"
    :private-question="isPrivate"
    :disabled="sending || !!ui.asking"
    :placeholder="placeholder"
    :maxlength="4000"
    :shots="data.groups.map(g => g.at(-1)!).reverse()"
    @submit="send()"
  >
    <template #status>
      <div class="m-comp__s dk" :class="{ 'is-ask': strip.wrap || notMet }">
        <button type="button" class="dk__now" :title="[strip.text, strip.more, under].filter(Boolean).join('\n')" @click="showNow">
          <UiRipenessDot :status="strip.dot" />
          <span :class="[strip.wrap ? 'dk__q' : 'm-cut', strip.tone]"><template v-if="strip.short"><span class="dk__long">{{ strip.text }}</span><span class="dk__short">{{ strip.short }}</span></template><template v-else>{{ strip.text }}</template><span v-if="strip.more" class="m-quiet tabular dk__more">{{ strip.more }}</span></span>
        </button>
        <template v-if="!strip.wrap && !unstarted">
          <UiSegmented v-model="(ui.look as RunLook)" class="dk__looks" :options="looks" :label="t('teamUI.look.label')" />
          <UiMenu class="dk__look" :items="lookItems" :width="208" placement="top-end" :label="t('teamUI.look.label')">
            <template #default="{ toggle, open }"><UiButton size="sm" aria-haspopup="menu" :aria-expanded="open" @click="toggle">{{ looks.find(l => l.value === ui.look)?.label }}<ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
          </UiMenu>
        </template>
        <UiButton v-if="archived" @click="emit('back')">{{ t('orchestrator.history.back') }}</UiButton>
        <template v-else-if="question && mine && !waiting">
          <UiButton v-if="question.kind === 'plan'" variant="primary" :loading="acting" :title="t('runUI.approve')" @click="respond('approve')">{{ t('teamUI.approve') }}</UiButton>
          <template v-else-if="question.kind === 'closure'">
            <UiButton v-if="canGoOn" :title="resumeHint" :loading="acting" @click="act(() => orch.resume(run.id))">{{ t('orchestrator.overview.resume') }}</UiButton>
            <UiButton @click="showNow">{{ t('teamUI.look.at') }}</UiButton>
            <UiButton v-if="canSign" variant="primary" :loading="acting" @click="respond('approve')">{{ t('runUI.sign') }}</UiButton>
          </template>
          <template v-else-if="question.options?.length && question.options.length <= 3">
            <UiButton v-for="(o, i) in question.options" :key="o" class="dk__opt" :variant="i === question.options.length - 1 ? 'primary' : 'secondary'" :disabled="acting" :title="o" @click="respond('answer', o)"><span class="m-cut">{{ o }}</span></UiButton>
          </template>
          <UiButton v-else @click="showNow">{{ t('runUI.answer') }}</UiButton>
        </template>
        <UiButton v-else-if="prompts.length" @click="threads.show(prompts[0]!.id)">{{ t('runUI.chat') }}</UiButton>
        <template v-else-if="notMet && mine">
          <UiButton v-if="canRecheck(run)" :title="resumeHint" :loading="acting" @click="act(() => orch.resume(run.id, true))">{{ t('teamUI.checkAgain') }}</UiButton>
          <UiButton variant="primary" :title="t('runUI.reviseHint')" @click="addPhase">{{ t('teamUI.addPhase') }}</UiButton>
        </template>
        <UiButton v-else-if="run.status === 'done'" :title="t('orchestrator.overview.newRunHint')" @click="emit('newRun')">{{ t('orchestrator.overview.newRun') }}</UiButton>
        <UiButton v-else-if="run.status === 'running' && mine" :loading="!!orch.pausing[run.id]" :title="t('orchestrator.overview.pauseHint')" @click="act(() => orch.pause(run.id))">{{ orch.pausing[run.id] ? t('orchestrator.overview.pausing') : t('orchestrator.overview.pause') }}</UiButton>
        <UiButton v-else-if="mine" variant="primary" :disabled="!canResume" :loading="acting" :title="resumeHint" @click="act(() => orch.resume(run.id))">{{ t('orchestrator.overview.resume') }}</UiButton>
        <UiMenu class="dk__menu" :items="menu" :width="264" placement="top-end" :label="t('teamUI.more')">
          <template #default="{ toggle, open }"><UiIconButton :label="t('teamUI.more')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Ellipsis /></UiIconButton></template>
        </UiMenu>
      </div>
      <p v-if="under" class="dk__under m-small selectable" :class="run.status === 'failed' ? 'is-fail' : 'm-quiet'" role="status">{{ under }}</p>
    </template>
    <template v-if="about || nMarks" #files>
      <div class="dk__about m-small m-second">
        <span v-if="about" class="dk__chip"><FileText aria-hidden="true" /><span class="m-cut">{{ about.title }}</span><UiIconButton size="sm" :label="t('runUI.remove')" @click="ui.about = ''"><X /></UiIconButton></span>
        <span v-if="nMarks">{{ t('teamUI.marks', { n: nMarks }, nMarks) }}</span>
      </div>
    </template>
    <template #left>
      <UiMenu :items="toItems" :width="304" placement="top-start" :label="t('runUI.recipient')">
        <template #default="{ toggle, open }"><UiButton variant="ghost" size="sm" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><span class="m-cut">{{ toLabel }}</span><ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
      </UiMenu>
      <UiMenu v-if="isPrivate" :items="asking.modelItems.value" :width="264" placement="top-start" :label="t('orchestrator.picker.model')">
        <template #default="{ toggle, open }"><UiButton variant="ghost" size="sm" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><span class="m-cut">{{ asking.modelLabel.value }}</span><ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
      </UiMenu>
      <UiMenu v-else-if="canSteer" :items="whenItems" :width="304" placement="top-start" :label="t('teamUI.when.label')">
        <template #default="{ toggle, open }"><UiButton variant="ghost" size="sm" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><span class="m-cut">{{ t(ui.now ? 'teamUI.when.now' : 'teamUI.when.after') }}</span><ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
      </UiMenu>
      <span v-if="line" class="dk__line m-small m-cut" :class="error || ui.askError ? 'is-fail' : 'm-quiet'" :title="line" :role="error || ui.askError ? 'alert' : 'status'">{{ line }}</span>
    </template>
    <template #send>
      <button type="button" class="icon-btn dk__send" :disabled="!ready" :aria-label="t('runUI.send')" :title="`${t('runUI.send')} (${sendKey})`" @click="send()"><ArrowUp /></button>
    </template>
  </OrchestratorComposer>
</template>

<style scoped>
.dk__now { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; min-height: 28px; text-align: left; }
.dk__now:hover .m-cut { text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
.dk__q { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; overflow-wrap: anywhere; }
.dk__more { margin-left: 5px; }
.dk__short { display: none; }
.dk__looks { flex: none; }
.dk__look { display: none; }
.dk__under { margin: 0; padding: 6px 23px; border-bottom: 1px solid var(--line-soft); overflow-wrap: anywhere; }
.dk__opt { max-width: 200px; }
.dk__about { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 12px 23px 0; }
.dk__chip { display: flex; align-items: center; gap: 8px; height: 32px; max-width: 280px; padding: 0 4px 0 7px; border: 1px solid var(--line); border-radius: var(--radius-sm); font-size: var(--text-sm); color: var(--fg); }
.dk__chip > svg { flex: none; width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.dk__line { flex: 0 1 auto; padding: 0 8px; }
.dk__send { margin-left: 6px; background: var(--paint-accent); color: var(--accent-fg); }
.dk__send:hover { background: var(--paint-accent-hover); color: var(--accent-fg); }
.dk__send:disabled { opacity: 1; background: var(--bg-active); color: var(--fg-subtle); }
@container (max-width: 660px) {
  .dk__looks { display: none; }
  .dk__look { display: block; }
}
@container (max-width: 560px) {
  .dk__more, .dk__long { display: none; }
  .dk__short { display: inline; }
  .dk.is-ask { flex-wrap: wrap; justify-content: flex-end; }
  /* What it says and the menu, then the answers below them. */
  .dk.is-ask .dk__now { flex-basis: calc(100% - 40px); }
  .dk.is-ask > :not(.dk__now, .dk__menu) { order: 1; }
}
</style>
