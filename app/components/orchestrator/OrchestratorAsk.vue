<script setup lang="ts">
import { ArrowUp, Database, Sparkles, X } from 'lucide-vue-next'
import AgentIcon from '~/components/ui/AgentIcon.vue'
import type { PrivateReply } from '~/composables/runWorkspace'
import type { Orchestration } from '~/types/orchestration'
import { AGENTS } from '~/types/chat'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { askTarget, matchCaptures, OPENCODE_ASK, questionScope, type Capture } from '~/utils/runWorkspace'
import { useModels } from '~/stores/models'
import { taskState } from '~/utils/runTasks'
import { criterionState } from '~/utils/criterionEvidence'
import { answerOutcome } from '~/utils/runInbox'
import { runState } from '~/utils/orchestratorView'
import { cleanExcerpt } from '~/utils/orchestrationSource'
import { formatTokens } from '~/agents/context'

const props = defineProps<{ run: Orchestration; phase?: string }>()
const { t, modelText, personaName, stateText } = useOrchestratorWords()
const orch = useOrchestrator()
const ui = useRunWorkspace()
const scratch = runScratch(props.run)
const { transcript, question, files, model, selected, sending, error } = toRefs(scratch)
const last = computed(() => transcript.value.at(-1))
const busy = ref(false)
const input = ref<{ focus: () => void }>()
const viewer = ref<{ attachment: (s: Capture) => Attachment }>()
const body = ref<HTMLElement>()
let trigger: HTMLElement | null = null
function close() {
  ui.ask = false
  nextTick(() => trigger?.focus({ preventScroll: true }))
}
watch(() => ui.ask, open => {
  if (open) trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
  if (open) nextTick(() => {
    if (body.value) body.value.scrollTop = scratch.top
    input.value?.focus()
  })
  else if (body.value) scratch.top = body.value.scrollTop
}, { flush: 'sync' })
onBeforeUnmount(() => { if (ui.ask && body.value) scratch.top = body.value.scrollTop })
const phaseOf = (id?: string) => props.run.phases.find(p => p.id === id)
const pictures = computed(() => {
  const ids = new Set(last.value?.ids)
  return ui.shots.filter(s => ids.has(s.id))
})
const readOnly = computed(() => !orch.canMessage(props.run.id))
const suggestions = computed(() => [
  t('runUI.phasePrompt', { n: 1 }), t('runUI.blockedPrompt'), t('runUI.screens'),
])
const usage = computed(() => transcript.value.reduce((sum, r) => sum + (r.usage ?? 0), 0))
/** The agents' marks as menu icons (`MenuItem.icon` takes a component without props). */
const ClaudeMark = () => h(AgentIcon, { agent: 'claude' })
const OpenCodeMark = () => h(AgentIcon, { agent: 'opencode' })
const catalog = useModels()
// Questions run on this computer, so it is this computer's OpenCode that lists the models.
watch(() => ui.ask, open => { if (open) void catalog.refreshHere('opencode') }, { immediate: true })
const models = computed(() => [
  { value: '', label: t('runUI.local'), icon: Database, hint: t('runUI.localOption') },
  ...AGENTS.claude.models.filter(m => m.id !== 'fable').map((m, i) => ({
    value: m.id, label: modelText('claude', m.id, null), icon: ClaudeMark, ...(i ? {} : { group: t('runUI.modelOption') }),
  })),
  // Only once OpenCode has answered here: without it the list would offer a CLI that is not installed.
  ...(catalog.lists.local?.opencode?.length ? catalog.list('opencode', null) : []).map((m, i) => ({
    value: OPENCODE_ASK + m.id, label: modelText('opencode', m.id, null), icon: OpenCodeMark, ...(i ? {} : { group: t('runUI.opencodeOption') }),
  })),
])

async function ask() {
  const text = question.value.trim()
  if (!text || busy.value || sending.value) return
  const submittedFrom = document.activeElement
  const run = props.run
  const id = questionScope(run.phases, text, last.value ? last.value.phase : props.phase)
  const p = phaseOf(id ?? undefined)
  const task = p?.tasks?.find(x => text.toLowerCase().includes(x.title.toLowerCase()))
  const revision = run.revision ?? run.updatedAt
  const screens = /screenshot|capture|screen\b|bildschirm|скрин|сним[ок]/iu.test(text)
  const blocked = /blocked|blockiert|заблокир/iu.test(text)
  const scoped = ui.shots.filter(s => id !== null && (!id || s.phase === id) && (!task || s.task === task.id))
  const { ids, missing } = matchCaptures(scoped, text)
  const reply: PrivateReply = { question: text, files: [...files.value], model: model.value, phase: p?.id, task: task?.id, revision, updatedAt: run.updatedAt, text: '', ids, screens }
  error.value = ''
  sending.value = true
  try {
    if (files.value.length && !model.value) { error.value = t('runUI.noModelFiles'); return }
    if (id === null) reply.text = t('runUI.noAnswer')
    else if (model.value) {
      const previous = transcript.value.filter(r => r.model === model.value).slice(-4).map(r => ({ question: r.question, text: r.text }))
      const result = await orch.askMango(run.id, text, files.value, id, model.value, previous)
      reply.text = result.text
      reply.usage = result.usage
    } else if (screens) reply.text = ids.length ? t('runUI.screens') : t('runUI.none')
    else if (blocked) {
      reply.text = (run.decisions ?? []).filter(d => d.status === 'pending' && (!id || !d.phase || d.phase === id)).map(d => d.question).join('\n') ||
        (run.outcome?.kind === 'incomplete' ? '' : run.note || t('runUI.emptyInbox'))
    } else {
      const answer = p ? [
        p.title + ' · ' + t('orchestrator.overview.phaseState.' + p.status),
        task ? task.brief : p.summary || p.goal,
        ...(task ? [task] : p.tasks ?? []).map(row => {
          const owner = run.personas.find(a => a.id === row.persona)
          const state = taskState(run, p, row)
          return [row.title, owner && personaName(owner), t('runUI.' + state.status), state.reason, row.report].filter(Boolean).join(' · ')
        }),
      ].join('\n') : run.summary
      const checks = p?.criteria?.map(c => c.description + ' · ' + t('runUI.' + criterionState(p, c)))
      reply.text = cleanExcerpt([answer, ...(checks ?? [])].filter(Boolean).join('\n'), 3000) || t('runUI.noAnswer')
    }
    if (!model.value && id !== null && !screens && run.status !== 'running' && run.status !== 'draft') {
      const facts = answerOutcome(run)
      const heading = t('runUI.outcome') + ' · ' + stateText(runState(run, null))
      const details = facts.exceptions.map(item => [item.phase, item.explanation || t('runUI.itemSkipped')].join(' · '))
      reply.text = cleanExcerpt([heading, ...facts.reasons.map(reason => t(`runUI.why_${reason}`)),
        facts.detail, ...details, facts.moreExceptions ? t('runUI.moreItems', { n: facts.moreExceptions }) : '',
        reply.text === t('runUI.noAnswer') ? '' : reply.text].filter(Boolean).join('\n'), 4000)
    }
    if (screens && missing.length) reply.text += '\n' + t('runUI.missingDevice', { names: missing.join(', ') })
    transcript.value = [...transcript.value.slice(-29), reply]
    selected.value = selected.value.filter(shot => ids.includes(shot.id))
    question.value = ''
    files.value = []
    await nextTick()
    body.value?.querySelector('article:last-of-type')?.scrollIntoView({ block: 'start' })
  } catch (e) { error.value = String(e) }
  finally {
    sending.value = false
    // Both submit controls are disabled during a request. Restore focus only if the
    // browser dropped it, leaving the person's new focus alone after a slow reply.
    await nextTick()
    if (ui.ask && !ui.dialog && (document.activeElement === document.body || document.activeElement === submittedFrom)) input.value?.focus()
  }
}
function draft(action: 'message' | 'review' | 'goal' | 'request') {
  if (!last.value) return
  const phases = [...new Set(selected.value.map(s => s.phase))]
  const phase = phases.length > 1 ? undefined : phases[0] ?? last.value.phase
  const task = selected.value.length === 1 ? selected.value[0]?.task : selected.value.length ? undefined : last.value.task
  const name = phaseOf(phase)?.title
  const chosen = selected.value.flatMap(s => {
    const current = pictures.value.find(shot => shot.id === s.id && shot.file?.id === s.file?.id)
    return current?.file && viewer.value ? [viewer.value.attachment(current)] : []
  })
  if (action === 'goal') {
    ui.goal = { text: last.value.text, files: [...(props.run.goalAttachments ?? []), ...chosen] }
    ui.dialog = 'goal'
  } else if (action === 'review') ui.feedback({ phase, task, attachments: chosen,
    evidence: chosen.length === 1 ? phaseOf(phase)?.evidence?.find(e => e.id === selected.value[0]?.id)?.id : undefined,
    revision: chosen.length === 1 ? selected.value[0]?.revision?.toString() : undefined,
  })
  else {
    ui.message = { text: action === 'request' ? t('runUI.requestText', { name: name ?? props.run.title }) : name && !task ? name + '\n' : '', files: chosen, task, phase }
    ui.dialog = 'messages'
  }
}
</script>

<template>
  <div class="ask run-stack" @keydown.esc.stop="close">
    <div class="run-row ask__header">
      <Sparkles :size="16" /><h3 class="run-title run-grow">{{ t('runUI.ask') }}</h3>
      <span class="run-muted">{{ t('runUI.private') }}</span>
      <UiButton v-if="transcript.length" size="sm" variant="ghost" :disabled="sending || busy" @click="transcript = []; selected = []">{{ t('runUI.clear') }}</UiButton>
      <UiIconButton :label="t('common.actions.close')" @click="close"><X /></UiIconButton>
    </div>
    <div ref="body" class="transcript run-section run-stack" aria-live="polite">
      <p v-if="!transcript.length" class="run-muted">{{ t('runUI.localHint') }}</p>
      <article v-for="(r, index) in transcript" :key="index" class="run-stack">
        <p class="question run-note selectable">{{ r.question }}</p>
        <ChatAttachmentList v-if="r.files.length" :attachments="r.files" />
        <div class="run-row run-muted">
          {{ r.model ? 'Claude · ' + modelText('claude', r.model, null) : t('runUI.local') }}
          <span>{{ t('runUI.revision', { n: r.revision }) }}</span>
          <span v-if="r.updatedAt !== run.updatedAt">{{ t('runUI.outdated') }}</span>
        </div>
        <p class="run-note selectable">{{ r.text }}</p>
        <button v-if="phaseOf(r.phase)" type="button" class="run-link" @click="ui.ask = false; ui.go({ view: r.task ? 'tasks' : 'results', phase: r.phase, task: r.task })">
          {{ phaseOf(r.phase)?.title }} · {{ r.task ? phaseOf(r.phase)?.tasks?.find(x => x.id === r.task)?.title : t('runUI.evidence') }}
        </button>
      </article>
      <template v-if="last">
        <OrchestratorCaptures v-if="pictures.length" ref="viewer" v-model="selected" :run="run" :shots="pictures" compact />
        <div class="run-row run-section">
          <template v-if="!readOnly">
            <UiButton v-if="!pictures.length && last.screens" size="sm" @click="draft('request')">{{ t('runUI.request') }}</UiButton>
            <UiButton size="sm" @click="draft('message')">{{ t('runUI.share') }}</UiButton>
            <UiButton v-if="run.format === 2" size="sm" @click="draft('review')">{{ t('runUI.toReview') }}</UiButton>
            <UiButton size="sm" variant="ghost" @click="draft('goal')">{{ t('orchestrator.messages.changeGoal') }}</UiButton>
          </template>
          <button type="button" class="run-link" @click="ui.ask = false; ui.gallery = { kind: 'screens', phase: last.phase ?? '' }; ui.go({ view: 'artifacts' })">{{ t('runUI.gallery') }}</button>
        </div>
      </template>
    </div>
    <div class="compose run-stack">
      <div v-if="!transcript.length" class="run-row suggestions">
        <UiButton v-for="s in suggestions" :key="s" size="sm" :disabled="busy || sending || !!question" @click="question = s; input?.focus()">{{ s }}</UiButton>
      </div>
      <OrchestratorComposer v-if="ui.ask" ref="input" v-model="question" v-model:attachments="files" v-model:busy="busy" :run="run" private-question :disabled="sending" :maxlength="4000" :rows="2" :placeholder="t('runUI.askHint')" @submit="ask" />
      <div class="run-row">
        <OrchestratorSelect v-model="model" class="run-grow ask-model" :disabled="busy || sending"
          :label="t('orchestrator.picker.model')" :options="models" />
        <span v-if="usage" class="run-muted">{{ t('orchestrator.overview.tokens', { n: formatTokens(usage) }) }}</span>
        <UiButton variant="primary" :loading="sending" :disabled="!question.trim() || busy || !model && !!files.length" :aria-label="t('runUI.ask')" @click="ask"><ArrowUp /></UiButton>
      </div>
      <p v-if="model || files.length" class="run-muted">{{ t(!model ? 'runUI.noModelFiles' : askTarget(model).agent === 'opencode' ? 'runUI.quotaOpenCode' : 'runUI.quota') }} {{ model ? t('runUI.modelHistory') : '' }}</p>
      <p v-if="error" class="run-error selectable" role="alert">{{ error }}</p>
    </div>
  </div>
</template>

<style scoped>
.ask { height: 100%; overflow: auto; container: ask / size; gap: var(--space-2); }
.ask__header { flex: none; }
.ask__header h3 { flex-basis: max-content; }
.transcript { flex: 1 1 auto; min-height: 64px; overflow: auto; padding-right: var(--space-1); }
.transcript > * { flex: none; }
.question { align-self: flex-end; max-width: 90%; padding: var(--space-2) var(--space-3); background: var(--bg-panel); border: 1px solid var(--line-soft); border-radius: var(--radius-lg) var(--radius-lg) var(--radius-xs) var(--radius-lg); }
.compose { flex: none; gap: var(--space-2); }
.ask-model :deep(.choice .icon) { width: 15px; height: 15px; color: var(--accent-ink); }
@container ask (max-height: 460px) {
  .suggestions { display: none; }
}
@container ask (max-height: 330px) {
  .transcript { padding-top: var(--space-1); }
  .compose { gap: var(--space-1); }
  .compose :deep(textarea) { padding-block: 0; }
  .compose :deep(.bar) { margin: 0 var(--space-2) 0 0; }
  .compose :deep(.compose) { padding: var(--space-1); grid-template-rows: minmax(1.5lh, 1fr); }
}
@container ask (max-width: 360px) {
  .ask__header { gap: var(--space-1); }
  .ask__header .run-muted { order: 1; flex-basis: 100%; }
}
@container ask (max-height: 240px) and (min-width: 460px) {
  .compose { display: grid; grid-template-columns: minmax(0, 1fr) minmax(136px, 30%); gap: var(--space-2); }
  .compose > .run-row { flex-direction: column; align-items: stretch; }
  .compose .ask-model { flex: none; }
  .compose > p { grid-column: 1 / -1; }
}
</style>
