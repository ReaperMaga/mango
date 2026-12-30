<script setup lang="ts">
import { ArrowUp, ChevronDown, Ellipsis, FileText, X } from 'lucide-vue-next'
import { AGENTS } from '~/types/chat'
import type { MenuItem } from '~/types/ui'
import ModelPicker from '~/components/model/ModelPicker.vue'
import type { DecisionAction, FeedbackItem } from '~/types/orchestration'
import { useRunAsk } from '~/composables/runAsk'
import { runView, selectStep, TO_MANGO, TO_TEAM, type RunData, type RunLook } from '~/composables/runWorkspace'
import { useStepWords } from '~/composables/runStepWords'
import { leadOf } from '~/utils/orchestration'
import { resumable, runState } from '~/utils/orchestratorView'
import {
  canSteerNow, dockActions, dockPlaceholder, dockQuestion, dockRecipients, dockRetry, dockStale, dockStep, dockStrip, goalNotMet, messageHint,
  planUnstarted, questionRules, resumeHint as resumeWords,
} from '~/utils/runDock'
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
const { t, lookup, personaName, who, stateText } = useStepWords(() => props.data)
const words = { t: lookup, personaName, who, stateText }
const run = computed(() => props.data.run)
const ui = runView(run.value)
const asking = useRunAsk(() => props.data)
const picker = ref<InstanceType<typeof ModelPicker> | null>(null)
const picking = ref(false)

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
  { value: 'office' as const, label: t('teamUI.look.office') },
  { value: 'time' as const, label: t('teamUI.look.time') },
  { value: 'made' as const, label: t('teamUI.look.made') },
])
/** The first plan gives the approval controls priority in the strip. */
const unstarted = computed(() => planUnstarted(run.value))
const lookItems = computed<MenuItem[]>(() => looks.value.map(l => ({ label: l.label, check: 'radio', checked: l.value === ui.look, onSelect: () => { ui.look = l.value } })))
const question = computed(() => dockQuestion(run.value))
const prompts = computed(() => (props.archived ? [] : teamPrompts(run.value)))

const rules = computed(() => questionRules(run.value, question.value))
const next = computed(() => stats.value?.job ?? null)
const canResume = computed(() => resumable(run.value, next.value))
const notMet = computed(() => goalNotMet(run.value))
/** What Resume does and spends, before it is pressed. */
const resumeHint = computed(() => resumeWords(run.value, next.value, words))
const actions = computed(() => new Set(dockActions({
  run: run.value, next: next.value, archived: props.archived, mine: mine.value, sent: !!waiting.value, prompted: !!prompts.value.length,
})))

const strip = computed(() => dockStrip({
  run: run.value, steps: props.data.steps, stats: stats.value, state: state.value, archived: props.archived, prompt: prompts.value[0],
}, words))
/** A question may occupy the switch's space. Keep the views reachable in More. */
const moreItems = computed<MenuItem[]>(() => strip.value.wrap || unstarted.value
  ? [...lookItems.value, ...props.menu.map((item, i) => i ? item : { ...item, divider: true })] : props.menu)
/** A run driven elsewhere shows its last saved copy: say so once that copy may lag behind. */
const stale = computed(() => (props.archived ? '' : dockStale(props.data.projection.live, lookup, formatLocale())))
const under = computed(() => [props.note, ...dockRetry(run.value, lookup, formatLocale()), elsewhere.value ? t(inEnvironment.value ? 'orchestrator.overview.inEnvironment' : 'orchestrator.overview.elsewhere') : '', stale.value].filter(Boolean).join(' · '))

/** Show what the strip talks about: the step under way, the question, or the end. */
function showNow() {
  const step = dockStep(run.value, props.data.steps)
  if (step) selectStep(run.value, step, { reveal: true })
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
  !(question.value.kind === 'closure' && rules.value.cap === 'mandatoryCap') && !waiting.value)
const toItems = computed<MenuItem[]>(() => [
  ...(canSay.value ? dockRecipients(run.value, words).map(r => ({ label: r.label, hint: r.hint, checked: ui.to === r.value, onSelect: () => to(r.value) })) : []),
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
const canSteer = computed(() => canSay.value && canSteerNow(run.value, ui.to))
const whenItems = computed<MenuItem[]>(() => [
  { label: t('teamUI.when.after'), hint: t('teamUI.when.afterHint'), check: 'radio', checked: !ui.now, onSelect: () => { ui.now = false } },
  { label: t('teamUI.when.now'), hint: t('teamUI.when.nowHint'), check: 'radio', checked: ui.now, onSelect: () => { ui.now = true } },
])
const about = computed(() => run.value.phases.flatMap(p => p.tasks ?? []).find(x => x.id === ui.about))
const placeholder = computed(() => (isPrivate.value ? t('teamUI.say.ask') : dockPlaceholder(run.value, answers.value, lookup)))
/** What happens to it, once something is written. */
const hint = computed(() => {
  if (!ui.text.trim() && !ui.files.length) return ''
  if (isPrivate.value) {
    const { agent } = asking.target.value
    return t(agent === 'opencode' ? 'runUI.quotaOpenCode' : 'runUI.quota', { agent: AGENTS[agent].name }) + (ui.transcript.length ? ' ' + t('runUI.modelHistory') : '')
  }
  return answers.value ? '' : messageHint(run.value, { to: ui.to, now: ui.now, files: ui.files }, words)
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
        <UiButton v-if="actions.has('back')" @click="emit('back')">{{ t('orchestrator.history.back') }}</UiButton>
        <template v-else-if="question && mine && !waiting">
          <UiButton v-if="actions.has('approve')" variant="primary" :loading="acting" :title="t('runUI.approve')" @click="respond('approve')">{{ t('teamUI.approve') }}</UiButton>
          <template v-else-if="question.kind === 'closure'">
            <UiButton v-if="actions.has('resume')" :title="resumeHint" :loading="acting" @click="act(() => orch.resume(run.id))">{{ t('orchestrator.overview.resume') }}</UiButton>
            <UiButton @click="showNow">{{ t('teamUI.look.at') }}</UiButton>
            <UiButton v-if="actions.has('sign')" variant="primary" :loading="acting" @click="respond('approve')">{{ t('runUI.sign') }}</UiButton>
          </template>
          <template v-else-if="actions.has('options')">
            <UiButton v-for="(o, i) in question.options ?? []" :key="o" class="dk__opt" :variant="i === question.options!.length - 1 ? 'primary' : 'secondary'" :disabled="acting" :title="o" @click="respond('answer', o)"><span class="m-cut">{{ o }}</span></UiButton>
          </template>
          <UiButton v-else @click="showNow">{{ t('runUI.answer') }}</UiButton>
        </template>
        <UiButton v-else-if="actions.has('chat')" @click="threads.show(prompts[0]!.id)">{{ t('runUI.chat') }}</UiButton>
        <template v-else-if="actions.has('addPhase')">
          <UiButton v-if="actions.has('recheck')" :title="resumeHint" :loading="acting" @click="act(() => orch.resume(run.id, true))">{{ t('teamUI.checkAgain') }}</UiButton>
          <UiButton variant="primary" :title="t('runUI.reviseHint')" @click="addPhase">{{ t('teamUI.addPhase') }}</UiButton>
        </template>
        <UiButton v-else-if="actions.has('newRun')" :title="t('orchestrator.overview.newRunHint')" @click="emit('newRun')">{{ t('orchestrator.overview.newRun') }}</UiButton>
        <UiButton v-else-if="actions.has('pause')" :loading="!!orch.pausing[run.id]" :title="t('orchestrator.overview.pauseHint')" @click="act(() => orch.pause(run.id))">{{ orch.pausing[run.id] ? t('orchestrator.overview.pausing') : t('orchestrator.overview.pause') }}</UiButton>
        <UiButton v-else-if="actions.has('resume')" variant="primary" :disabled="!canResume" :loading="acting" :title="resumeHint" @click="act(() => orch.resume(run.id))">{{ t('orchestrator.overview.resume') }}</UiButton>
        <UiMenu class="dk__menu" :items="moreItems" :width="264" placement="top-end" :label="t('teamUI.more')">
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
      <UiButton v-if="isPrivate" variant="ghost" size="sm" class="dk__model" :title="picking ? undefined : `${AGENTS[asking.target.value.agent].name}: ${asking.modelLabel.value}`" aria-haspopup="menu" :aria-expanded="picking" @click="picker?.toggle($event.currentTarget as HTMLElement)">
        <UiAgentIcon :agent="asking.target.value.agent" /><span class="m-cut">{{ asking.modelLabel.value }}</span><ChevronDown class="btn__chev" aria-hidden="true" />
      </UiButton>
      <UiMenu v-else-if="canSteer" :items="whenItems" :width="304" placement="top-start" :label="t('teamUI.when.label')">
        <template #default="{ toggle, open }"><UiButton variant="ghost" size="sm" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><span class="m-cut">{{ t(ui.now ? 'teamUI.when.now' : 'teamUI.when.after') }}</span><ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
      </UiMenu>
      <ModelPicker
        v-if="isPrivate"
        ref="picker"
        :where="null"
        :agents="asking.agents.value"
        :agent="asking.target.value.agent"
        :model="asking.target.value.model"
        :list="asking.listOf"
        :note="id => t(id === 'opencode' ? 'runUI.opencodeOption' : 'runUI.modelOption')"
        :refresh="() => {}"
        no-settings
        @pick="asking.pick"
        @open="o => (picking = o)"
      />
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
.dk__model { flex: 0 1 auto; min-width: 0; }
.dk__about { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 12px 23px 0; }
.dk__chip { display: flex; align-items: center; gap: 8px; height: 32px; max-width: 280px; padding: 0 4px 0 7px; border: 1px solid var(--line); border-radius: var(--radius-sm); font-size: var(--text-sm); color: var(--fg); }
.dk__chip > svg { flex: none; width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.dk__line { flex: 0 1 auto; padding: 0 8px; }
.dk__send { margin-left: 6px; background: var(--paint-accent); color: var(--accent-fg); }
.dk__send:hover { background: var(--paint-accent-hover); color: var(--accent-fg); }
.dk__send:disabled { opacity: 1; background: var(--bg-active); color: var(--fg-subtle); }
@container (max-width: 700px) {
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
