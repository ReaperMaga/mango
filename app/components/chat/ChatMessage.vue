<script setup lang="ts">
import type { Component } from 'vue'
import { importChat } from '~/composables/orchestratorImport'
import { Check, CircleAlert, Copy, Ellipsis, GitFork, Network, Pencil, Pin, RefreshCw, Reply } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { Message, Part, Thread } from '~/types/chat'
import { formatDuration } from '~/utils/time'
import { noticeText } from '~/utils/chatTexts'
import { formatLocale } from '~/i18n'
import { formatCost, formatTokens } from '~/agents/context'
import { copyText } from '~/utils/clipboard'
import { AGENTS } from '~/types/chat'
import { useThreads } from '~/stores/threads'
import { useSlices } from '~/stores/slices'
import { readable } from '~/slices/replies'
import { chatReadOnly } from '~/composables/chatReadOnly'
import { createdBy } from '~/utils/githubLinks'
import { useWorkspace } from '~/stores/workspace'
import { chatRowsKey, useChatFolders } from '~/composables/chatRows'
import { guarded, reg as pluginReg, shown } from '~/plugin-host/registry'
import PluginIcon from '~/plugin-host/ui/PluginIcon.vue'
import type { MessageActionContext } from '~/plugin-host/types'

const props = defineProps<{ message: Message; thread: Thread; last: boolean; source?: Message; replying?: boolean }>()
const emit = defineEmits<{ reply: [id?: string]; jump: [id: string] }>()
const { t } = useI18n()
const threads = useThreads()
const ws = useWorkspace()

/** Still being written. Not while the run only waits on background tasks: this answer is complete. */
const live = computed(() => props.last && ['running', 'queued', 'waiting'].includes(props.thread.status) && !threads.live[props.thread.id]?.idle)
/** An agent of a run answers in a form Mango reads. Here is what it says in it. */
const inRun = computed(() => !!props.thread.team && !!useSlices().byId(props.thread.team.run))
type Step = Extract<Part, { type: 'thinking' } | { type: 'tool' }>
type Segment =
  | { kind: 'part'; key: string; part: Part; i: number }
  | { kind: 'steps'; key: string; steps: Step[]; end: number }

/**
 * A delegated task stays on its own row, so its link to the sub-agent's chat is never folded away;
 * so does a call that opened a pull request or issue, with its link to the Pull requests tool window, and one
 * that shows pictures.
 */
const isStep = (p: Part): p is Step =>
  p.type === 'thinking' || (p.type === 'tool' && !p.childId && !p.images?.length && !createdBy(p).length)

/*
 * What the step rows need from the chat: the folders its agent works in (a command's `cd` into one is left
 * out of its row; a remote project's are inside its environment) and the chat, for a created item's pill.
 */
provide(chatRowsKey, { folders: useChatFolders(() => props.thread), threadId: computed(() => props.thread.id) })

/**
 * A step still under way while the reply is live: the composer's box names it, and ChatSteps counts it once it
 * ends. Alone it is no row yet. A delegated task stays, so its sub-agent's chat can be opened while it works.
 */
const inFlight = (p: Part) => live.value && (
  (p.type === 'tool' && p.status === 'running' && !p.childId)
  || (p.type === 'thinking' && p.seconds === 0))

/** Thinking and tool steps, one or many in a row, are one ChatSteps; everything else renders on its own. */
const segments = computed<Segment[]>(() => {
  const parts = props.message.parts
  // Which rows Settings > Chats shows. Approvals, questions and errors always show.
  const mode = ws.toolCalls
  const lastText = parts.map(p => p.type).lastIndexOf('text')
  const shown = parts.map((p, i) => i).filter((i) => {
    const p = parts[i]!
    if (inFlight(p) && !isStep(p)) return false
    if (mode === 'zen') return p.type === 'approval' || p.type === 'question' || p.type === 'notice' || i === lastText
    if (p.type === 'tool' && !p.childId && !createdBy(p).length) {
      if (mode === 'hide') return false
      if (mode === 'hide-ok') return p.status !== 'ok'
    }
    return true
  })
  const out: Segment[] = []
  for (let n = 0; n < shown.length;) {
    let last = n
    while (isStep(parts[shown[n]!]!) && last + 1 < shown.length && isStep(parts[shown[last + 1]!]!)) last++
    const i = shown[n]!
    if (isStep(parts[i]!)) {
      const steps = shown.slice(n, last + 1).map(k => parts[k]) as Step[]
      out.push({ kind: 'steps', key: `s:${steps[0]!.id ?? i}`, steps, end: shown[last]! })
    } else {
      const part = parts[i]!
      out.push({ kind: 'part', key: `p:${('id' in part && part.id) || i}`, part, i })
    }
    n = last + 1
  }
  return out
})

const clock = computed(() => new Date(props.message.createdAt).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' }))
const sentAt = computed(() => new Date(props.message.createdAt).toLocaleString(formatLocale()))
const plainText = computed(() => props.message.parts.flatMap(p => (p.type === 'text' ? [p.text] : [])).join('\n\n'))

/** Plugins' hover actions for this message (`chat.messageActions`). */
const actionCtx = computed<MessageActionContext>(() => ({
  threadId: props.thread.id,
  messageId: props.message.id,
  role: props.message.role === 'user' ? 'user' : 'assistant',
  text: plainText.value,
}))
const pluginActions = computed(() => pluginReg.messageActions.filter(a => shown(a, actionCtx.value)))
function runAction(a: (typeof pluginActions.value)[number]) {
  const ctx = { ...actionCtx.value }
  void guarded(a.pluginId, `message action ${a.id}`, () => a.run(ctx))
}

const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
async function copy() {
  if (!(await copyText(plainText.value))) return
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copied.value = false), 1600)
}
onBeforeUnmount(() => clearTimeout(copiedTimer))

const busy = computed(() => ['running', 'queued', 'waiting'].includes(props.thread.status))
/**
 * A sub-agent's chat is written by its parent's run only, and a team chat by whoever drives its run while that is
 * not this window: nothing to edit or ask again there.
 */
const writable = computed(() => !props.thread.parentId && !props.message.fromAgent && !chatReadOnly(props.thread.id))
/** Messages (this one included) that editing or asking again here would remove. */
const cuts = computed(() => threads.cutCount(props.thread.id, props.message.id))
const sentTitle = computed(() => (props.message.writtenAt
  ? t('chat.message.written', { written: new Date(props.message.writtenAt).toLocaleTimeString(formatLocale()), sent: new Date(props.message.createdAt).toLocaleTimeString(formatLocale()) })
  : sentAt.value))

/* Editing: the message turns into a field; saving cuts the chat back to here and runs it again. */
const editing = ref(false)
const draft = ref('')
const field = ref<{ el: HTMLTextAreaElement | null } | null>(null)
async function startEdit() {
  draft.value = plainText.value
  editing.value = true
  await nextTick()
  field.value?.el?.focus()
  field.value?.el?.setSelectionRange(draft.value.length, draft.value.length)
}
function saveEdit() {
  if (!draft.value.trim() && !props.message.attachments?.length) return
  editing.value = false
  void threads.editMessage(props.thread.id, props.message.id, draft.value)
}
function onEditKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); editing.value = false }
  else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); saveEdit() }
}
watch(busy, (b) => { if (b) editing.value = false })

/* Asking again removes what follows: with more than this exchange after it, the menu asks twice. */
const confirmAgain = ref(false)
let confirmTimer: ReturnType<typeof setTimeout> | undefined
function again() {
  if (cuts.value > 2 && !confirmAgain.value) {
    confirmAgain.value = true
    clearTimeout(confirmTimer)
    confirmTimer = setTimeout(() => (confirmAgain.value = false), 4000)
    return
  }
  confirmAgain.value = false
  void threads.regenerate(props.thread.id, props.message.id)
}
onBeforeUnmount(() => clearTimeout(confirmTimer))

/*
 * The menu behind ⋯: mounted with the first press only (a long chat has hundreds of messages). The text selected
 * in the message is what "Turn into a run" takes: it is kept from the press, as the menu takes the focus.
 */
const menu = ref<{ showAt: (x: number, y: number) => void } | null>(null)
const menuOn = ref(false)
const more = ref<{ $el: HTMLElement } | null>(null)
let selected: Range | null = null
async function openMore() {
  const now = window.getSelection()
  selected = now?.rangeCount ? now.getRangeAt(0).cloneRange() : null
  confirmAgain.value = false
  menuOn.value = true
  await nextTick()
  const r = more.value?.$el.getBoundingClientRect()
  if (r) menu.value?.showAt(r.right - 240, r.bottom + 4)
}
function turnIntoRun() {
  if (selected) {
    const now = window.getSelection()
    now?.removeAllRanges()
    now?.addRange(selected)
  }
  importChat(props.thread, props.message, { currentTarget: more.value?.$el ?? null } as unknown as MouseEvent)
}
const canReply = computed(() => writable.value && !!(plainText.value.trim() || (props.message.role === 'user' && props.message.attachments?.length)))
const reply = () => emit('reply', props.replying ? undefined : props.message.id)
const canAgain = computed(() => props.message.role === 'agent' && writable.value && !busy.value && !props.message.idle)
const moreItems = computed<MenuItem[]>(() => {
  const mine = props.message.role === 'user'
  const { thread, message } = props
  return [
    ...(mine && canReply.value ? [{ label: t('chat.message.reply'), icon: Reply, onSelect: reply }] : []),
    ...(mine && writable.value ? [{ label: t('chat.message.branch'), icon: GitFork, onSelect: () => threads.branchFrom(thread.id, message.id) }] : []),
    ...(writable.value ? [{ label: message.pinned ? t('chat.message.unpin') : t('chat.message.pin'), icon: Pin, onSelect: () => threads.togglePin(thread.id, message.id) }] : []),
    ...(plainText.value ? [{ label: t('setupUI.open'), icon: Network, onSelect: turnIntoRun }] : []),
    ...pluginActions.value.map((a, i) => ({ label: a.label, icon: h(PluginIcon, { icon: a.icon }) as unknown as Component, divider: i === 0, onSelect: () => runAction(a) })),
    ...(canAgain.value
      ? [{ label: confirmAgain.value ? t('chat.message.againConfirm', cuts.value - 1) : t('chat.message.again'), icon: RefreshCw, divider: true, danger: confirmAgain.value, keepOpen: cuts.value > 2 && !confirmAgain.value, onSelect: again }]
      : []),
  ]
})

const usageLine = computed(() => {
  const u = props.message.usage
  if (!u) return ''
  return [t('chat.message.usage', { input: formatTokens(u.input), output: formatTokens(u.output) }), ...(u.costUsd !== undefined ? [formatCost(u.costUsd)] : [])].join(' · ')
})

/** How long the turn took, on the footer line: the bare time, or how it ended when that was not done. */
const took = computed(() => {
  const ms = props.message.elapsedMs
  if (ms === undefined) return null
  const time = formatDuration(ms)
  const outcome = props.message.outcome
  return {
    text: outcome === 'stopped' ? t('chat.message.stoppedAfter', { time }) : outcome === 'error' ? t('chat.message.failedAfter', { time }) : time,
    title: t(outcome === 'stopped' ? 'chat.message.stoppedAfter' : outcome === 'error' ? 'chat.message.failedAfter' : 'chat.message.workedFor', { time }),
  }
})

const lastTextIndex = computed(() => {
  for (let i = props.message.parts.length - 1; i >= 0; i--) if (props.message.parts[i]!.type === 'text') return i
  return -1
})
</script>

<template>
  <article v-if="message.role === 'user'" class="msg msg--user" :data-message-id="message.id">
    <p v-if="message.fromAgent" class="msg__from m-small m-quiet">{{ thread.team ? t('orchestrator.chat.task') : t('chat.message.taskFrom', { agent: AGENTS[thread.agent].name }) }}</p>
    <form v-if="editing" class="m-me msg__edit" @submit.prevent="saveEdit">
      <ChatReply v-if="source" :source="source" @jump="$emit('jump', $event)" />
      <ChatAttachmentList v-if="message.attachments?.length" :attachments="message.attachments" />
      <UiTextarea ref="field" v-model="draft" :rows="3" :grow="14" :aria-label="t('chat.message.edit')" @keydown="onEditKey" />
      <div class="m-acts">
        <p class="m-grow m-small m-quiet">{{ cuts > 1 ? t('chat.message.replaces', { n: cuts - 1 }) : '' }}</p>
        <UiButton variant="ghost" @click="editing = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="primary" type="submit" :disabled="!draft.trim() && !message.attachments?.length">{{ t('chat.message.sendAgain') }}</UiButton>
      </div>
    </form>
    <!-- Your message, the full width of the column; its time and actions over its end on hover or focus. -->
    <div v-else class="m-me">
      <div class="selectable">
        <ChatReply v-if="source" :source="source" @jump="$emit('jump', $event)" />
        <template v-for="(p, i) in message.parts" :key="i">
          <!-- What Mango told an agent of a run is long, and what the agent did is what the chat is read for. -->
          <SlicesFold v-if="p.type === 'text' && message.fromAgent && thread.team" class="msg__mine" :text="p.text" :lines="3" markdown />
          <p v-else-if="p.type === 'text'" class="msg__mine">{{ p.text }}</p>
        </template>
        <ChatAttachmentList v-if="message.attachments?.length" class="msg__files" :attachments="message.attachments" />
      </div>
      <Pin v-if="message.pinned" class="msg__pin" :aria-label="t('chat.pane.pinned')" role="img" />
      <div class="msg__side">
        <time class="m-small m-quiet tabular" :datetime="new Date(message.createdAt).toISOString()" :title="sentTitle">{{ clock }}</time>
        <UiIconButton v-if="writable && !busy" :label="t('chat.message.editAgain')" @click="startEdit"><Pencil /></UiIconButton>
        <UiIconButton v-if="plainText" :label="copied ? t('common.actions.copied') : t('chat.message.copy')" @click="copy"><Check v-if="copied" /><Copy v-else /></UiIconButton>
        <UiIconButton v-if="moreItems.length" ref="more" :label="t('chat.pane.more')" aria-haspopup="menu" @mousedown.prevent @click="openMore"><Ellipsis /></UiIconButton>
      </div>
    </div>
    <UiMenu v-if="menuOn" ref="menu" :items="moreItems" :width="240" :max-width="360" :label="t('chat.pane.more')" />
  </article>

  <article v-else class="msg msg--agent" :data-message-id="message.id">
    <ChatOrchestratorRun v-if="message.orchestratorId" :thread="thread" :run-id="message.orchestratorId" />
    <template v-for="seg in segments" :key="seg.key">
      <ChatSteps v-if="seg.kind === 'steps'" :steps="seg.steps" :live="live" />
      <template v-else>
        <ChatTool v-if="seg.part.type === 'tool'" :part="seg.part" />
        <ChatApproval
          v-else-if="seg.part.type === 'approval'"
          :part="seg.part"
          :agent-name="AGENTS[thread.agent].name"
          :thread="thread"
          @resolve="allow => threads.resolveApproval(thread.id, message.id, seg.i, allow)"
          @always="(drafts, scope) => threads.allowAlways(thread.id, message.id, seg.i, drafts, scope)"
        />
        <ChatQuestion
          v-else-if="seg.part.type === 'question'"
          :part="seg.part"
          :agent-name="AGENTS[thread.agent].name"
          @answer="answers => threads.answerQuestion(thread.id, message.id, seg.i, answers)"
        />
        <p v-else-if="seg.part.type === 'notice'" class="msg__notice" :class="{ 'is-fail': seg.part.level === 'error' }" :role="seg.part.level === 'error' ? 'alert' : undefined">
          <CircleAlert v-if="seg.part.level === 'error'" aria-hidden="true" />
          <span class="selectable">{{ noticeText(seg.part.text) }}</span>
        </p>
        <ChatMarkdown
          v-else-if="seg.part.type === 'text'"
          data-message-text
          class="msg__text"
          :text="inRun ? readable(seg.part.text, live) : seg.part.text"
          :base="thread.projectPath"
          :thread-id="thread.id"
          :streaming="live && seg.i === lastTextIndex && seg.i === message.parts.length - 1"
        />
      </template>
    </template>
    <ChatChanges v-if="!live" :message="message" :thread="thread" />
    <!-- One last line: when and for how long (tokens and cost on hover or focus), its actions at the end. -->
    <div v-if="!live && message.parts.length" class="msg__foot m-small m-quiet tabular">
      <span class="m-cut">
        <time :datetime="new Date(message.createdAt).toISOString()" :title="sentTitle">{{ clock }}</time><template v-if="took"> · <span :title="took.title">{{ took.text }}</span></template><span v-if="usageLine" class="msg__more"> · {{ usageLine }}</span>
      </span>
      <span class="msg__acts">
        <UiIconButton v-if="writable && message.pinned" :label="t('chat.message.unpin')" active @click="threads.togglePin(thread.id, message.id)"><Pin /></UiIconButton>
        <UiIconButton v-if="canReply" :label="t('chat.message.reply')" :active="replying" @click="reply"><Reply /></UiIconButton>
        <UiIconButton v-if="plainText" :label="copied ? t('common.actions.copied') : t('chat.message.copy')" @click="copy"><Check v-if="copied" /><Copy v-else /></UiIconButton>
        <UiIconButton v-if="writable" :label="t('chat.message.branch')" @click="threads.branchFrom(thread.id, message.id)"><GitFork /></UiIconButton>
        <UiIconButton v-if="moreItems.length" ref="more" :label="t('chat.pane.more')" aria-haspopup="menu" @mousedown.prevent @click="openMore"><Ellipsis /></UiIconButton>
      </span>
    </div>
    <UiMenu v-if="menuOn" ref="menu" :items="moreItems" :width="240" :max-width="360" :label="t('chat.pane.more')" />
  </article>
</template>

<style scoped>
.msg { min-width: 0; }
.msg--agent { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.msg__from { margin: 0 0 4px; padding: 0 24px; }
.m-me { position: relative; }
.msg__mine { margin: 0; white-space: pre-wrap; }
.msg__files:not(:first-child) { margin-top: 8px; }
.msg__pin { position: absolute; top: 15px; right: 15px; width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.msg__side { position: absolute; top: 9px; right: 9px; display: flex; align-items: center; padding-left: 8px; background: inherit; opacity: 0; transition: opacity var(--dur-fast) var(--ease-out); }
.msg__side time { margin-right: 4px; }
.m-me:is(:hover, :focus-within) .msg__side, .msg__side:has([aria-expanded='true']) { opacity: 1; }

.msg__edit { display: grid; gap: 8px; }
.msg__edit p { margin: 0; }

/* Text at 24, a block of code's box at 0: its own text lines up with the words around it. */
/* (ChatMarkdown has two roots, so it takes no scoped class.) */
.msg--agent > :deep(.msg__text) { padding: 0 24px; }
.msg--agent > :deep(.msg__text > .md__code) { margin: 0 -24px; }
.msg__notice { display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 0 24px; color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); overflow-wrap: anywhere; }
.msg__notice.is-fail { color: var(--ripe-error-fg); }
.msg__notice svg { flex: none; width: 16px; height: 16px; margin-top: 2px; stroke-width: 1.75; }

.msg__foot { display: flex; align-items: center; min-height: var(--h-row); margin-top: -8px; padding: 0 18px 0 24px; }
.msg__acts { display: flex; flex: none; margin-left: auto; }
.msg__foot > .m-cut { text-overflow: clip; }
.msg:is(:hover, :focus-within) .msg__foot > .m-cut { text-overflow: ellipsis; }
.msg__more { opacity: 0; transition: opacity var(--dur-fast) var(--ease-out); }
.msg:is(:hover, :focus-within) .msg__more { opacity: 1; }

/* Where a jump from the message list or a find lands: marked for a moment. */
.msg.is-flash { border-radius: var(--radius-lg); animation: msg-flash 1400ms var(--ease-out); }
@keyframes msg-flash { 0%, 40% { background: var(--bg-active); } 100% { background: transparent; } }
@media (prefers-reduced-motion: reduce) { .msg.is-flash { animation: none; } }
</style>
