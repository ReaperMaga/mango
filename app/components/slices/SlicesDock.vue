<script setup lang="ts">
import { ArrowUp, ChevronDown, X } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { SliceRun } from '~/types/slices'
import { canLook } from '~/slices/apply'
import { LIMITS } from '~/slices/contract'
import { mendable } from '~/slices/record'
import { headlineOf, stageOf, talkOf, writable, type Need, type NextStep } from '~/slices/view'
import { plain } from '~/slices/words'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'

/**
 * The foot of a run's page: what was said last, then the one box. Its strip says where the run is and has the next step;
 * what is written goes to the whole run, to one slice, or says what is wrong with something the person looked at.
 */
const props = defineProps<{ run: SliceRun; needs: Need[]; next: NextStep; now: number }>()
const emit = defineEmits<{ history: [] }>()
const slices = useSlices()
const orch = useOrchestrator()
const threads = useThreads()
const ws = useWorkspace()
const { t, headline, ago } = useSliceWords(() => props.run.projectPath)
const { page, tryTo, writeTo, pull } = useSliceActs(() => props.run)
const stage = computed(() => stageOf(props.run))
const busy = computed(() => slices.busy[props.run.id])

/* ---------- the strip ---------- */
const head = computed(() => headlineOf(props.run, props.needs, busy.value, page.value.picked))
const says = computed(() => headline(head.value.says))
/** Something is written: sending it is the next step then. */
const writing = computed(() => !!page.value.text.trim())
const stepping = ref(false)
async function step() {
  if (stepping.value) return
  const { id } = props.run
  stepping.value = true
  if (props.next === 'pull') await pull()
  else await tryTo(async () => {
    switch (props.next) {
      case 'approve': return slices.act(id, { kind: 'approve' })
      case 'answers': {
        const answers = Object.fromEntries(props.run.plan!.questions.map(q => [q.id, page.value.picked[q.id] ?? q.answer ?? q.assumed]))
        if (!await slices.act(id, { kind: 'answer', answers })) return false
        page.value.picked = {}
        return true
      }
      case 'resume': return slices.resume(id)
      case 'new': await slices.next(props.run.projectPath)
    }
  })
  stepping.value = false
}
/** Another goal is not the thing to do while something of this one can still be put right. */
const quiet = computed(() => writing.value || (props.next === 'new' && mendable(props.run).length > 0))
const label = computed(() => ({ approve: t('slices.build'), answers: t('slices.replan'), resume: t('slices.resume'), pull: t('slices.pull'), new: t('slices.newGoal') } as Record<string, string>)[props.next ?? ''])
const going = computed(() => props.run.status === 'running' && !busy.value)

/** Another button may just have come under the pointer: a double click on "Start building" must not pause the run again. */
const SETTLE_MS = 700
let changed = 0
watch(() => [label.value, going.value, busy.value].join(), () => { changed = performance.now() }, { flush: 'sync' })
function early(e: MouseEvent) {
  if (!e.detail || performance.now() - changed > SETTLE_MS || !(e.target as Element).closest('.btn')) return
  e.preventDefault()
  e.stopPropagation()
}

const earlier = computed(() => orch.archivedFor(props.run.projectPath).length + slices.earlier(props.run.projectPath).length)
const menu = computed<MenuItem[]>(() => [
  // Beside a next step (the plan is there, its commands are still tried) there is no room for a second and a third button.
  ...(going.value && label.value ? [{ label: t('slices.pause'), hint: t('slices.pauseHint'), onSelect: () => { void tryTo(() => slices.pause(props.run.id)) } }] : []),
  ...(going.value || busy.value === 'pausing' ? [{ label: t('slices.stop'), hint: t('slices.stopHint'), onSelect: () => { void tryTo(() => slices.stop(props.run.id)) } }] : []),
  ...(stage.value === 'planning' ? [] : [{ label: t(page.value.goal ? 'slices.goalHide' : 'slices.goal'), onSelect: () => { page.value.goal = !page.value.goal; if (page.value.goal) slicesView.look = 'list' } }]),
  ...(threads.byId(props.run.chats.plan ?? '') ? [{ label: t('slices.plannerChat'), onSelect: () => threads.show(props.run.chats.plan!) }] : []),
  ...(props.run.status !== 'running' && props.next !== 'new' ? [{ label: t('slices.newGoal'), divider: true, onSelect: () => { void tryTo(async () => { await slices.next(props.run.projectPath) }) } }] : []),
  ...(earlier.value ? [{ label: t('slices.earlier'), aside: String(earlier.value), onSelect: () => emit('history') }] : []),
])

/* ---------- what was said ---------- */
const talk = computed(() => {
  const now = talkOf(props.run, props.now)
  return now && page.value.closed !== (now.answer ?? now.said).id ? now : null
})
const titleOf = (id: string | undefined) => props.run.slices.find(s => s.id === id)?.title ?? ''

/* ---------- the box ---------- */
const box = ref<{ focus(): void }>()
watch(() => page.value.focus, () => nextTick(() => box.value?.focus()))
const speaking = ref(false)
const to = computed(() => page.value.to)
const toSlice = computed(() => (to.value && 'slice' in to.value ? to.value.slice : ''))
const open = computed(() => (stage.value === 'build' ? writable(props.run) : []))
/* Whom it was for has landed or is gone: back to the whole run. */
watch([open, () => props.run.checks], () => {
  if (toSlice.value && !open.value.some(s => s.id === toSlice.value)) page.value.to = null
  if (page.value.offer && !open.value.some(s => s.id === page.value.offer)) page.value.offer = null
  if (to.value && 'wrong' in to.value && !props.run.checks.some(c => c.id === (to.value as { wrong: string }).wrong && canLook(props.run, c))) page.value.to = null
})
const toItems = computed<MenuItem[]>(() => [
  { label: t('slices.toWhole'), check: 'radio', checked: !to.value, onSelect: () => writeTo(null) },
  ...open.value.map((s, i): MenuItem => ({ label: s.title, check: 'radio', checked: toSlice.value === s.id, divider: !i, onSelect: () => writeTo({ slice: s.id }) })),
])
/** The check the person says something is wrong with. */
const wrongWith = computed(() => (to.value && 'wrong' in to.value ? props.run.checks.find(c => c.id === (to.value as { wrong: string }).wrong)?.text ?? '' : ''))
const toLabel = computed(() => (toSlice.value ? t('slices.toSlice', { title: titleOf(toSlice.value) }) : t('slices.toWhole')))
const placeholder = computed(() => {
  if (to.value && 'wrong' in to.value) return t('slices.say.wrong')
  if (toSlice.value) return t(props.run.slices.find(s => s.id === toSlice.value)?.aside?.reason === 'question' ? 'slices.say.answer' : 'slices.say.slice')
  return t(`slices.say.${({ setup: 'goal', planning: 'planning', plan: 'plan', build: 'run', done: 'done' } as const)[stage.value]}`)
})
const sending = ref(false)
const ready = computed(() => writing.value && !speaking.value && !sending.value && busy.value !== 'sending')
async function send() {
  if (!ready.value) return
  const text = page.value.text.trim()
  const attachments = page.value.files.length ? page.value.files : undefined
  const at = to.value
  sending.value = true
  const went = await tryTo(() => (at && 'wrong' in at
    ? slices.act(props.run.id, { kind: 'look', check: at.wrong, ok: false, text, ...(attachments ? { attachments } : {}) })
    : slices.say(props.run.id, text, { ...(at ? { slice: at.slice } : {}), ...(attachments ? { attachments } : {}) })))
  sending.value = false
  if (went && page.value.text.trim() === text) Object.assign(page.value, { text: '', files: [], to: null })
}
function escape(e: KeyboardEvent) {
  if (!to.value || e.defaultPrevented) return
  e.stopPropagation()
  page.value.to = null
}
</script>

<template>
  <div class="dk" @keydown.esc="escape">
    <div v-if="talk" class="dk__talk">
      <p class="dk__said"><b>{{ t('slices.you') }}</b><span class="m-cut" :title="talk.said.text">{{ talk.said.text }}</span><span class="m-quiet dk__when">{{ [talk.said.slice ? t('slices.toSlice', { title: titleOf(talk.said.slice) }) : '', talk.said.taken ? ago(talk.said.at, now) : t('slices.waitsToRead')].filter(Boolean).join(' · ') }}</span></p>
      <div v-if="talk.answer" class="dk__answer"><b>{{ t('slices.planner') }}</b><SlicesFold :text="talk.answer.text" :lines="3" markdown /></div>
      <UiIconButton class="dk__x" :label="t('slices.dismiss')" @click="page.closed = (talk.answer ?? talk.said).id"><X /></UiIconButton>
    </div>
    <SlicesComposer ref="box" v-model="page.text" v-model:attachments="page.files" v-model:busy="speaking" :project-path="run.projectPath" :label="wrongWith ? `${placeholder} ${wrongWith}` : toLabel" :placeholder="placeholder" :maxlength="LIMITS.words" :disabled="sending" @submit="send">
      <template #status>
        <div class="m-comp__s dk__s" @click.capture="early">
          <UiRipenessDot :status="head.dot" />
          <span class="m-grow m-cut" :title="plain(says)"><SlicesText :said="says" /></span>
          <!-- An agent's turn may take long: until it has ended, one can still change one's mind. -->
          <template v-if="(going && !label) || busy === 'pausing'">
            <UiButton v-if="busy" variant="ghost" size="sm" @click="tryTo(() => slices.resume(run.id))">{{ t('slices.resume') }}</UiButton>
            <UiButton v-else variant="ghost" size="sm" :title="t('slices.pauseHint')" @click="tryTo(() => slices.pause(run.id))">{{ t('slices.pause') }}</UiButton>
          </template>
          <UiButton v-if="label && !busy" :variant="quiet ? 'secondary' : 'primary'" size="sm" :loading="stepping" @click="step">{{ label }}</UiButton>
          <OrchestratorMore v-if="menu.length" :items="menu" :label="t('slices.more')" />
        </div>
        <p v-if="page.error || slices.trouble[run.id]" class="dk__error m-small is-fail" role="alert">{{ page.error || slices.trouble[run.id] }}</p>
      </template>
      <template #left>
        <template v-if="to && 'wrong' in to">
          <span class="dk__to m-second m-cut" :title="wrongWith">{{ wrongWith }}</span>
          <UiIconButton :label="t('common.actions.cancel')" shortcut="Esc" @click="page.to = null"><X /></UiIconButton>
        </template>
        <template v-else-if="open.length">
          <UiMenu class="dk__menu" :items="toItems" :width="304" placement="top-start" :label="t('slices.to')">
            <template #default="{ toggle, open: on }"><UiButton variant="ghost" size="sm" :title="toLabel" aria-haspopup="menu" :aria-expanded="on" @click="toggle"><span class="m-cut">{{ toLabel }}</span><ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
          </UiMenu>
          <UiButton v-if="page.offer && page.offer !== toSlice" class="dk__offer" variant="ghost" size="sm" :title="t('slices.offer', { title: titleOf(page.offer) })" @click="writeTo({ slice: page.offer })"><span class="m-cut">{{ t('slices.offer', { title: titleOf(page.offer) }) }}</span></UiButton>
        </template>
      </template>
      <template #send>
        <button type="button" class="icon-btn dk__send" :disabled="!ready" :aria-label="t('slices.send')" :title="`${t('slices.send')} (${ws.sendKey === 'enter' ? 'Enter' : `${modLabel()}+Enter`})`" @click="send"><ArrowUp /></button>
      </template>
    </SlicesComposer>
  </div>
</template>

<style scoped>
.dk { container: dock / inline-size; }
/* A long answer that was opened scrolls here: the box stays where it is, and the page can still be read. */
.dk__talk { position: relative; container: talk / inline-size; display: grid; gap: 4px; max-height: 40vh; margin-bottom: 8px; padding: 12px 40px 4px 24px; overflow: auto; --fold-line: var(--lh-sm); }
.dk__talk b { font-weight: var(--strong); }
.dk__said { display: grid; grid-template-columns: auto minmax(0, max-content) auto; justify-content: start; column-gap: 8px; margin: 0; }
.dk__when { overflow: hidden; max-width: 240px; text-overflow: ellipsis; white-space: nowrap; }
.dk__answer { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 8px; align-items: start; }
.dk__answer :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
.dk__x { position: absolute; top: 8px; right: 8px; }
.dk__s { padding-right: 9px; gap: 4px; }
.dk__s > .m-grow { margin-left: 4px; }
@container talk (max-width: 440px) {
  .dk__answer { grid-template-columns: minmax(0, 1fr); }
}
.dk__error { margin: 0; padding: 6px 23px; border-bottom: 1px solid var(--line-soft); overflow-wrap: anywhere; }
.dk__to { padding: 0 8px; }
.dk__menu { flex: 0 1 auto; min-width: 0; }
.dk__menu > .btn { max-width: 100%; }
.dk__offer { flex: 0 1 auto; min-width: 0; }
/* The menu beside it has every slice. */
@container dock (max-width: 520px) {
  .dk__offer { display: none; }
}
.dk__send { margin-left: 6px; background: var(--paint-accent); color: var(--accent-fg); }
.dk__send:hover { background: var(--paint-accent-hover); color: var(--accent-fg); }
/* Nothing to send: there is one filled button at a time. */
.dk__send:disabled { opacity: 1; background: var(--bg-active); color: var(--fg-subtle); }
</style>
