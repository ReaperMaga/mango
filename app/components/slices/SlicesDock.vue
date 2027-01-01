<script setup lang="ts">
import { ArrowUp, Check, X } from 'lucide-vue-next'
import type { SliceRun } from '~/types/slices'
import { canLook } from '~/slices/apply'
import { LIMITS } from '~/slices/contract'
import { actionOf, boxOf, meantFor, questionsOf, type Question } from '~/slices/questions'
import { checkOf } from '~/slices/record'
import { landedOn, talkOf, type Button } from '~/slices/view'
import { plain } from '~/slices/words'
import { useGit } from '~/stores/git'
import { useSlices } from '~/stores/slices'
import { useWorkspace } from '~/stores/workspace'

/**
 * The foot of a run's page: one box. It asks one question at a time, with its answers where the send arrow is until something
 * is typed. What is typed is for the slice that is open, else for the whole run, unless the question says otherwise.
 */
const props = defineProps<{ run: SliceRun; active: boolean; asking: string[]; now: number }>()
/** Somebody goes to a question about this slice. One that comes up by itself moves nothing: it names its slice. */
const emit = defineEmits<{ about: [slice: string] }>()
const slices = useSlices()
const ws = useWorkspace()
const { t, question: words, placeholder: hint, whom, button, ago } = useSliceWords(() => props.run.projectPath)
const { page, openSlice, embedded, open, go, keepRule, tryTo } = useSliceActs(() => props.run)
const busy = computed(() => slices.busy[props.run.id])

/* ---------- the question ---------- */
const all = computed(() => questionsOf(props.run, { asking: props.asking, picked: page.value.picked, open: openSlice.value, wrong: page.value.wrong }))
/** The keyboard is in the box, or on one of its buttons. */
const inBox = ref(false)
const box = computed(() => boxOf(props.run, all.value, { at: page.value.at, open: openSlice.value }, page.value.meant, inBox.value))
const question = computed<Question | null>(() => box.value.question)
/** Whom the words are for that are written now. */
const typed = computed(() => box.value.typed)
/** A rule and an answer to the planner are only words. */
const onlyWords = computed(() => typed.value.to === 'pick' || typed.value.to === 'rule')
/** There is something to send: words, or files alone. */
const writing = computed(() => !!page.value.text.trim() || (!!page.value.files.length && !onlyWords.value))
/** Dictating, or writing down what was said. */
const speaking = ref(false)
/* From the first letter on, or the first word that is spoken, they have somebody they are for, and only the person takes them elsewhere. */
// A change of layout (for example, switching to List) can hide a selection without changing it.
// Only an actual selection change may take an existing draft to another slice.
watch([() => writing.value || speaking.value, () => slices.selected[props.run.id]?.slice ?? null, () => page.value.wrong], ([on, selected, wrong], [was, before]) => {
  if (on && !page.value.meant) page.value.at = question.value?.key ?? null
  const open = was && before !== selected ? selected : page.value.meant ? page.value.meant.open : openSlice.value
  page.value.meant = on ? meantFor(props.run, all.value, { at: page.value.at, open, wrong }, page.value.meant) : null
}, { immediate: true, flush: 'sync' })
/* The check they wanted to say something about is settled, or gone. */
watch(() => { const c = page.value.wrong === null ? undefined : checkOf(props.run, page.value.wrong); return page.value.wrong !== null && !(c && canLook(props.run, c)) }, (gone) => { if (gone) page.value.wrong = null }, { immediate: true })

/** The work is only on this computer, as far as Git knows: that is known of the branch that is checked out. */
const unpushed = computed(() => {
  const at = landedOn(props.run)
  const here = useGit().status(props.run.projectPath)
  return !!at && here?.branch === at.branch && (here.upstream ? here.ahead > 0 : !!props.run.settings.newBranch)
})
const says = computed(() => (question.value ? words(question.value, props.now, { unpushed: unpushed.value }) : null))

/** Its place among them, in an order that stays when another slice is opened. */
const order = computed(() => {
  const calm = questionsOf(props.run, { asking: props.asking, picked: page.value.picked, wrong: page.value.wrong })
  return calm.filter(q => all.value.some(x => x.key === q.key))
})
const place = computed(() => order.value.findIndex(q => q.key === question.value?.key))
function show(q: Question | undefined) {
  if (!q) return
  // Beside the page stands what the box is about.
  if (openSlice.value && q.slice && q.slice !== openSlice.value) open(q.slice)
  page.value.at = q.key
  if (q.slice) emit('about', q.slice)
}
onMounted(() => { if (question.value?.slice) emit('about', question.value.slice) })
/** With the keyboard it can be pressed again: the button goes with its question, and there is one at the next. */
async function further(e: MouseEvent) {
  show(order.value[(place.value + 1) % order.value.length])
  await nextTick()
  if (!e.detail) foot.value?.querySelector<HTMLElement>('.qu__n')?.focus()
}

/* ---------- its answers ---------- */
/** The best one is at the far right, under the thumb of everybody who only wants to go on. */
const answers = computed(() => (question.value?.answers ?? []).map((b, i) => ({ b, main: !i && !b.plain })).reverse())
/** What was pressed and has not happened yet. */
const pressing = ref<string | null>(null)
const waits = computed(() => pressing.value !== null || busy.value === 'starting' || busy.value === 'stopping')
async function press(b: Button) {
  if (waits.value) return
  // The button cannot keep the keyboard: it is off until it is done, and then it is gone.
  if (inBox.value) field.value?.focus()
  pressing.value = b.label
  await go(b.does)
  pressing.value = null
}
/** The answer to a question of the planner, and on to the one after it. */
function choose(id: string, option: string) {
  const at = order.value[order.value.findIndex(q => q.key === `pick ${id}`) + 1]
  page.value.picked[id] = option
  // Its last question may be another one now: whether the plan has to change.
  page.value.at = order.value.some(x => x.key === at?.key) ? at!.key : order.value.at(-1)?.key ?? null
}

/** A question that has just come up takes no click: a double click on the one before it must do nothing. */
const SETTLE_MS = 700
let changed = 0
const foot = ref<HTMLElement>()
watch(() => [question.value?.key, props.run.plan?.at, busy.value].join(), () => {
  changed = performance.now()
  // What had the keyboard goes with its question.
  if (!foot.value?.contains(document.activeElement)) return
  void nextTick(() => { if (props.active && document.activeElement === document.body) field.value?.focus() })
}, { flush: 'pre' })
/* What went wrong was about the question before. Words that could not be sent are still there, and so is why. */
watch(() => question.value?.key, () => { if (!writing.value) page.value.error = '' })
/** The buttons of the field too: they move to where an answer was. */
function early(e: MouseEvent) {
  if (performance.now() - changed > SETTLE_MS || !(e.target as Element).closest('[data-answer], .m-comp__c')) return
  e.preventDefault()
  e.stopPropagation()
}

/* ---------- what is written ---------- */
const field = ref<{ focus(): void }>()
watch(() => page.value.focus && props.active, async (on) => {
  if (!on) return
  page.value.focus = false
  await nextTick()
  field.value?.focus()
  if (question.value?.slice) emit('about', question.value.slice)
}, { immediate: true })
function came() {
  // They see what is asked: it stays over words that were written for something else.
  if (!inBox.value && page.value.meant && question.value) page.value.at = question.value.key
  inBox.value = true
}
const left = (e: FocusEvent) => { inBox.value = !!foot.value?.contains(e.relatedTarget as Node | null) }
const placeholder = computed(() => {
  // Keep the recipient visible in a narrow inspector. Specific instructions for an answer still take precedence.
  if (embedded.value && (!question.value || question.value.what.code === 'paused')) {
    if (typed.value.to === 'slice') return t('slices.map.messageBuilder')
    if (typed.value.to === 'run') return t('slices.map.messagePlanner')
  }
  return hint(props.run, typed.value, question.value)
})
const sending = ref(false)
let turned = 0
watch(() => JSON.stringify(typed.value), () => { if (writing.value) turned = performance.now() })
const ready = computed(() => writing.value && !speaking.value && !sending.value && busy.value !== 'sending')
async function send() {
  // Whom they are for has only just changed: nobody has seen that yet.
  if (!ready.value || performance.now() - turned < SETTLE_MS) return
  // The one they are written on, also when another run is shown by the time they have arrived.
  const on = page.value
  const { files } = on
  const text = on.text.trim()
  const to = typed.value
  if (to.to === 'pick') {
    on.text = ''
    return choose(to.question, text)
  }
  sending.value = true
  const action = actionOf(props.run, to, { id: `n-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, text, attachments: files })
  const went = to.to === 'rule' ? await keepRule(to.hint, text) : !!action && await tryTo(() => slices.act(props.run.id, action))
  sending.value = false
  if (!went) return
  if (to.to === 'wrong') on.wrong = null
  Object.assign(on, { text: '', at: null, ...(to.to === 'rule' ? {} : { files: [] }) })
}

/* ---------- what was said ---------- */
const talk = computed(() => {
  const last = all.value.length ? null : talkOf(props.run, props.now)
  return last && page.value.closed !== (last.answer ?? last.said).id ? last : null
})
const about = computed(() => props.run.slices.find(s => s.id === talk.value?.said.slice)?.title)
const saidLast = computed(() => talk.value?.said.text || (talk.value?.said.attachments ?? []).map(a => a.name).join(', '))
const error = computed(() => page.value.error || slices.trouble[props.run.id])
</script>

<template>
  <div ref="foot" class="dk" @click.capture="early" @focusin="came" @focusout="left">
    <div v-if="talk" class="dk__talk">
      <p class="dk__said"><b>{{ t('slices.you') }}</b><span class="m-cut" :title="saidLast">{{ saidLast }}</span><span class="m-quiet dk__when">{{ [about ? t('slices.toSlice', { title: about }) : '', talk.said.taken ? ago(talk.said.at, now) : t('slices.waitsToRead')].filter(Boolean).join(' · ') }}</span></p>
      <div v-if="talk.answer" class="dk__answer"><b>{{ t('slices.planner') }}</b><SlicesFold :text="talk.answer.text" :lines="3" markdown /></div>
      <UiIconButton class="dk__x" :label="t('slices.dismiss')" @click="page.closed = (talk.answer ?? talk.said).id"><X /></UiIconButton>
    </div>
    <SlicesComposer
      ref="field" v-model="page.text" v-model:attachments="page.files" v-model:busy="speaking" :project-path="run.projectPath" :label="[says?.title, placeholder].filter(Boolean).join(' ')" :placeholder="placeholder"
      :maxlength="LIMITS.words" :disabled="sending" :no-files="onlyWords" @submit="send"
    >
      <template #status>
        <section v-if="question && says" :key="question.key" class="qu" :aria-label="says.title">
          <div class="qu__h">
            <h2>{{ says.title }}</h2>
            <button v-if="order.length > 1" type="button" class="qu__n tabular" :title="t('slices.q.next')" :aria-label="`${t('slices.q.count', { at: place + 1, n: order.length })}. ${t('slices.q.next')}`" @click="further">{{ t('slices.q.count', { at: place + 1, n: order.length }) }}</button>
          </div>
          <SlicesFold v-if="says.said.length" class="qu__s" :text="plain(says.said)" :lines="4"><SlicesText :said="says.said" @go="go" /></SlicesFold>
          <SlicesFold v-if="says.detail" class="qu__d m-small" :text="says.detail" :lines="3" />
          <SlicesPictures v-if="question.pictures.length" class="qu__p" :pictures="question.pictures" />
          <ul v-if="question.what.code === 'pick'" class="qu__c">
            <li v-for="o in question.what.options" :key="o">
              <button type="button" class="m-row m-row--flat" data-answer :aria-pressed="question.what.picked === o" @click="choose(question.what.question.id, o)">
                <span>{{ o }}<span v-if="o === question.what.question.assumed" class="m-quiet qu__a">{{ t('slices.q.assumed') }}</span></span>
                <span v-if="question.what.picked === o" class="m-row__e"><Check aria-hidden="true" /></span>
              </button>
            </li>
          </ul>
        </section>
        <p v-if="error" class="dk__error m-small is-fail" role="alert">{{ error }}</p>
        <p v-if="box.tell" class="dk__to m-small is-wait m-cut" role="status">{{ whom(run, typed) }}</p>
      </template>
      <template v-if="answers.length && !writing" #answers>
        <UiButton v-for="{ b, main } in answers" :key="`${question!.key} ${b.label}`" data-answer size="sm" :variant="main ? 'primary' : 'secondary'" :loading="pressing === b.label || (main && busy === 'starting')" :disabled="waits" @click="press(b)">{{ button(b) }}</UiButton>
      </template>
      <template v-else #send>
        <button type="button" class="icon-btn dk__send" :disabled="!ready" :aria-label="t('slices.send')" :title="`${t('slices.send')} (${ws.sendKey === 'enter' ? 'Enter' : `${modLabel()}+Enter`})`" @click="send"><ArrowUp /></button>
      </template>
    </SlicesComposer>
  </div>
</template>

<style scoped>
/* A long answer that was opened scrolls here: the box stays where it is, and the page can still be read. */
.dk__talk { position: relative; container: talk / inline-size; display: grid; gap: 4px; max-height: 40vh; margin-bottom: 8px; padding: 12px 40px 4px 24px; overflow: auto; --fold-line: var(--lh-sm); }
.dk__talk b { font-weight: var(--strong); }
.dk__said { display: grid; grid-template-columns: auto minmax(0, max-content) auto; justify-content: start; column-gap: 8px; margin: 0; }
.dk__when { overflow: hidden; max-width: 240px; text-overflow: ellipsis; white-space: nowrap; }
.dk__answer { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 8px; align-items: start; }
.dk__answer :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
.dk__x { position: absolute; top: 8px; right: 8px; }
@container talk (max-width: 440px) {
  .dk__answer { grid-template-columns: minmax(0, 1fr); }
}
.dk__to { margin: 0; padding: 8px 23px 0; }
.dk__error { margin: 0; padding: 6px 23px; border-bottom: 1px solid var(--line-soft); overflow-wrap: anywhere; }

/* The question over the text. A long one that was opened scrolls: the answers stay in sight. */
.qu { max-height: 50vh; padding: 17px 23px 16px; overflow: auto; border-bottom: 1px solid var(--line-soft); --fold-line: var(--lh-sm); }
.qu__h { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
.qu__h h2 { min-width: 0; margin: 0; font-size: var(--text-lg); line-height: var(--lh-lg); font-weight: var(--strong); overflow-wrap: anywhere; text-wrap: pretty; }
.qu__n { flex: none; color: var(--fg-subtle); }
.qu__n:hover { color: var(--fg); }
.qu__s { margin-top: 2px; color: var(--fg-muted); text-wrap: pretty; }
.qu__d { margin-top: 4px; color: var(--fg-subtle); --fold-line: var(--lh-xs); }
.qu__p { margin-top: 12px; }
/* Their text starts where the question does. */
.qu__c { margin: 8px -8px -4px; padding: 0; list-style: none; }
.qu__c .m-row { min-height: var(--h-ctl); color: var(--fg); }
.qu__c .m-row > :first-child { padding: 6px 0; overflow-wrap: anywhere; }
.qu__c svg { color: var(--accent-ink); }
.qu__a { margin-left: 8px; }
@container box (max-width: 360px) {
  .qu { padding: 11px; }
  .qu__h { gap: var(--space-2); }
  .dk__to, .dk__error { padding-inline: 11px; white-space: normal; overflow-wrap: anywhere; }
}

/* The button beside "Looks right" stands on the box's own ground. */
.dk :deep(.sc__answers .btn--secondary) { border-color: var(--line-strong); }
.dk__send { margin-left: 6px; background: var(--paint-accent); color: var(--accent-fg); }
.dk__send:hover { background: var(--paint-accent-hover); color: var(--accent-fg); }
/* Nothing to send: there is one filled button at a time. */
.dk__send:disabled { opacity: 1; background: var(--bg-active); color: var(--fg-subtle); }
</style>
