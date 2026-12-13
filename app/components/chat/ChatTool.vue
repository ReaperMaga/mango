<script setup lang="ts">
import { ArrowUpRight, ChevronRight, CircleAlert, FileText, FilePen, FilePlus, GitBranchPlus, Search, SquareTerminal, Globe, Wrench } from 'lucide-vue-next'
import type { Part } from '~/types/chat'
import { openImage } from '~/utils/imageViewer'
import { useThreads } from '~/stores/threads'
import { useLinks } from '~/stores/links'
import { createdBy, linkFromRef, type ItemRef } from '~/utils/githubLinks'
import { itemNumber } from '~/utils/forge'
import { toolLabel, toolSummary } from '~/utils/chatTexts'
import { stateOf } from '~/utils/linkState'
import { checkSummary } from '~/utils/linkChecks'
import { lineCounts, stripCd } from '~/utils/toolRows'
import { baseName } from '~/utils/paths'
import { chatRowsKey } from '~/composables/chatRows'

type ToolPart = Extract<Part, { type: 'tool' }>
const props = defineProps<{ part: ToolPart }>()
const { t } = useI18n()
const rows = inject(chatRowsKey, null)

const ICONS = {
  read: FileText,
  edit: FilePen,
  write: FilePlus,
  search: Search,
  bash: SquareTerminal,
  web: Globe,
  other: Wrench,
} as const

const expandable = computed(() => !!(props.part.output || props.part.diff?.length))
const open = ref(props.part.status === 'error')
function toggle() { if (expandable.value) open.value = !open.value }

/** A delegated task has a chat of its own: the sub-agent's. */
const threads = useThreads()
const child = computed(() => (props.part.childId ? threads.byId(props.part.childId) : null))

/** A pull request, merge request or issue this call opened: linked to the chat, shown in the Pull requests tool window. */
const created = computed(() => createdBy(props.part))
const links = useLinks()

/**
 * What the row says. The call's own description when its CLI gave one, else the verb; a file's row names the
 * file and leaves its path to the dimmed part. The command or path follows, without a `cd` into the chat's folder.
 */
const FILES = new Set(['read', 'edit', 'write'])
const text = computed(() => {
  const p = props.part
  const verb = p.label ? toolLabel(p.label) : t(`chat.tool.${p.status === 'running' ? 'doing' : 'done'}.${p.tool}`)
  const target = p.tool === 'bash' ? stripCd(p.target, rows?.folders.value ?? []) : p.target
  // What follows the words is machine text (a command, a path, an address), except an 'other' tool's subject
  // (a sub-agent's task, a plan's step), which is prose.
  const mono = p.tool !== 'other'
  if (p.description) return { label: p.description, detail: target, mono }
  if (!p.label && FILES.has(p.tool) && target) {
    const name = baseName(target)
    return { label: `${verb} ${name}`, detail: name === target ? '' : target, mono }
  }
  return { label: verb, detail: target, mono }
})

const counts = computed(() => lineCounts(props.part.summary))
const icon = computed(() => (props.part.status === 'error' ? CircleAlert : created.value.some(c => c.kind === 'pr') ? GitBranchPlus : ICONS[props.part.tool]))

/** The pill for a created item: its state's icon, its number, and its checks when they are known (never read just for this). */
const pills = computed(() => created.value.map((it) => {
  const linked = (threads.rootOf(rows?.threadId.value ?? '')?.links ?? []).find(l => l.key === it.key)
  const item = links.details[it.key]?.item ?? null
  const state = item?.state ?? linked?.state
  const look = stateOf(it.kind, state, item?.stateReason, it.provider)
  let note: { tone: string; text: string } | null = null
  if (it.kind === 'pr' && (state === 'merged' || state === 'closed')) note = { tone: look.tone, text: look.word.toLowerCase() }
  else if (it.kind === 'pr' && item) {
    const checks = checkSummary(item, t)
    if (checks) note = { tone: checks.tone, text: t(`chat.tool.checks.${checks.tone}`) }
  }
  return { it, icon: look.icon, note }
}))

const showTitle = (it: ItemRef) =>
  t(it.kind === 'issue' ? 'chat.tool.showIssue' : it.provider === 'gitlab' ? 'chat.tool.showMr' : 'chat.tool.showPr', { number: itemNumber(it) })
function showCreated(item: ItemRef) {
  // Chats from before linking existed get the link now. The pane was focused on mousedown.
  const chat = threads.activeThread
  if (chat) threads.link(chat.id, linkFromRef(item, 'agent'))
  links.show(item.key)
}
</script>

<template>
  <div class="tool" :class="[`tool--${part.status}`, { 'is-open': open && expandable, 'is-expandable': expandable }]">
    <!-- The whole line opens the detail; its button carries the keyboard and the state. -->
    <div class="tool__line" @click="toggle">
      <component
        :is="expandable ? 'button' : 'span'"
        :type="expandable ? 'button' : undefined"
        class="tool__main"
        :aria-expanded="expandable ? open : undefined"
        :title="text.label"
      >
        <span class="tool__icon">
          <span v-if="part.status === 'running'" class="tool__spin" aria-hidden="true" />
          <component :is="icon" v-else aria-hidden="true" />
        </span>
        <span class="tool__label">{{ text.label }}</span>
      </component>
      <button
        v-for="p in pills"
        :key="p.it.key"
        type="button"
        class="tool__pr"
        :title="showTitle(p.it)"
        @click.stop="showCreated(p.it)"
      >
        <component :is="p.icon" aria-hidden="true" />
        <b class="tabular">{{ itemNumber(p.it) }}</b>
        <span v-if="p.note" class="tool__pr-state" :class="`is-${p.note.tone}`"><i aria-hidden="true" />{{ p.note.text }}</span>
      </button>
      <component :is="text.mono ? 'code' : 'span'" v-if="text.detail" class="tool__cmd" :class="{ 'tool__cmd--words': !text.mono }" :title="text.detail">{{ text.detail }}</component>
      <span v-else class="tool__fill" />
      <span v-if="counts" class="tool__stat tabular">
        <span class="tool__add">+{{ counts.add }}</span><span v-if="counts.del !== null" class="tool__del">−{{ counts.del }}</span>
      </span>
      <span v-else-if="part.summary" class="tool__sum tabular">{{ toolSummary(part.summary) }}</span>
      <button v-if="child" type="button" class="tool__open" :title="t('chat.tool.openSub', { title: child.title })" @click.stop="threads.show(child.id)">
        <span>{{ t('common.actions.open') }}</span><ArrowUpRight aria-hidden="true" />
      </button>
      <ChevronRight v-if="expandable" class="tool__caret" aria-hidden="true" />
    </div>

    <ul v-if="part.images?.length" class="tool__images" :aria-label="t('chat.tool.images')">
      <li v-for="(img, i) in part.images" :key="img.id">
        <button type="button" class="tool__image" :aria-label="t('chat.view', { name: img.name })" :title="img.name" @click="openImage(part.images!, i)">
          <img v-if="img.thumb" :src="img.thumb" alt="">
        </button>
      </li>
    </ul>

    <UiReveal>
      <div v-if="open && expandable" class="tool__detail selectable">
        <div v-if="part.diff?.length" class="diff" role="table" :aria-label="t('chat.tool.diff')">
          <div v-for="(l, i) in part.diff" :key="i" class="diff__line" :class="`diff__line--${l.kind}`" role="row">
            <span class="diff__sign" aria-hidden="true">{{ l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : l.kind === 'hunk' ? '⋯' : ' ' }}</span>
            <span class="diff__text">{{ l.text || ' ' }}</span>
          </div>
        </div>
        <pre v-else-if="part.output" class="tool__out">{{ part.output }}</pre>
      </div>
    </UiReveal>
  </div>
</template>

<style scoped>
.tool { font-size: var(--text-sm); }
/* A step: icon, what it did, then its command or path dimmed; the row reaches a little past the text column. */
.tool__line {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 28px;
  padding: 0 var(--space-2);
  margin: 0 calc(var(--space-2) * -1);
  border-radius: var(--radius-sm);
  color: var(--fg-subtle);
}
.tool.is-expandable .tool__line { cursor: pointer; }
.tool.is-expandable .tool__line:hover { background: var(--bg-hover); }
.tool__main { flex: 0 1 auto; display: flex; align-items: center; gap: var(--space-2); min-width: 0; max-width: 60%; text-align: left; border-radius: var(--radius-xs); }
.tool__main:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tool__icon { width: 16px; height: 16px; display: grid; place-items: center; flex: none; color: var(--fg-subtle); }
.tool__icon svg { width: 14px; height: 14px; stroke-width: 1.75; }
.tool__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; color: var(--fg-muted); }
.tool__cmd {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-xs);
  color: var(--fg-faint);
}
.tool__cmd--words { font-size: var(--text-sm); color: var(--fg-subtle); }
.tool__fill { flex: 1; }
.tool__stat { flex: none; display: inline-flex; gap: 6px; font-family: var(--font-mono); font-size: var(--text-xs); }
.tool__add { color: var(--diff-add-fg); }
.tool__del { color: var(--diff-del-fg); }
.tool__sum { flex: none; font-size: var(--text-xs); color: var(--fg-faint); }
.tool__caret { width: 13px; height: 13px; flex: none; color: var(--fg-faint); transition: transform var(--dur-fast) var(--ease-out); }
.tool.is-open .tool__caret { transform: rotate(90deg); }

/* What the step made, right after its name: a pill with the item's number and its checks. */
.tool__pr {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 20px;
  padding: 0 8px 0 7px;
  border-radius: var(--radius-pill);
  background: var(--bg-panel);
  font-size: var(--text-xs);
  color: var(--fg-muted);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.tool__pr:hover { background: var(--bg-active); color: var(--fg); }
.tool__pr:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tool__pr svg { width: 12px; height: 12px; stroke-width: 1.85; color: var(--accent-ink); }
.tool__pr b { font-weight: 560; color: var(--fg); }
.tool__pr-state { display: inline-flex; align-items: center; gap: 5px; }
.tool__pr-state i { width: 7px; height: 7px; border-radius: 50%; }
.tool__pr-state.is-pending, .tool__pr-state.is-running { color: var(--ripe-running-fg); }
.tool__pr-state.is-pending i, .tool__pr-state.is-running i { background: var(--ripe-running); }
.tool__pr-state.is-failure, .tool__pr-state.is-error { color: var(--ripe-error-fg); }
.tool__pr-state.is-failure i, .tool__pr-state.is-error i { background: var(--ripe-error); }
.tool__pr-state.is-success, .tool__pr-state.is-done { color: var(--ripe-done-fg); }
.tool__pr-state.is-success i, .tool__pr-state.is-done i { background: var(--ripe-done); }
.tool__pr-state.is-queued, .tool__pr-state.is-idle { color: var(--fg-subtle); }
.tool__pr-state.is-queued i, .tool__pr-state.is-idle i { background: var(--fg-faint); }

.tool__open {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 6px 0 8px;
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 540;
  color: var(--accent-ink);
  transition: background var(--dur-fast) var(--ease-out);
}
.tool__open:hover { background: var(--bg-active); }
.tool__open:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tool__open svg { width: 13px; height: 13px; stroke-width: 1.85; }

.tool--running .tool__label { color: var(--fg); }
.tool--error .tool__icon { color: var(--ripe-error); }
.tool--error .tool__label, .tool--error .tool__sum { color: var(--ripe-error-fg); }

.tool__spin {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 1.75px solid var(--ripe-running);
  border-right-color: transparent;
  animation: spin 0.75s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.tool__images {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 2px 0 6px 24px;
  padding: 0;
  list-style: none;
}
.tool__image {
  display: block;
  height: 72px;
  max-width: 160px;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  cursor: zoom-in;
  transition: border-color var(--dur-fast) var(--ease-out);
}
.tool__image:hover { border-color: var(--line-strong); }
.tool__image:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tool__image img { display: block; height: 100%; width: auto; max-width: 160px; object-fit: cover; }

.tool__detail {
  margin: 4px 0 6px 24px;
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  overflow: hidden;
}
/*
 * Opened (an edit's diff, a command's output): the row becomes the header of a card on the panel step,
 * the detail its inset code area below.
 */
.tool.is-open {
  margin: 4px 0 4px calc(var(--space-2) * -1);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
  overflow: hidden;
}
.tool.is-open .tool__line { margin: 0; min-height: 34px; padding: 0 var(--space-2) 0 var(--space-3); border-radius: 0; }
.tool.is-open .tool__line:hover { background: none; }
.tool.is-open .tool__detail { margin: 0; border-radius: 0; }
.tool__out {
  margin: 0;
  padding: var(--space-3);
  font-size: var(--text-xs);
  line-height: 1.6;
  color: var(--fg-muted);
  white-space: pre-wrap;
  max-height: 260px;
  overflow: auto;
}
.diff { font-family: var(--font-mono); font-size: var(--text-xs); line-height: 1.7; padding: 6px 0; overflow-x: auto; }
.diff__line { display: flex; padding-right: var(--space-3); white-space: pre; min-width: max-content; }
.diff__sign { width: 24px; flex: none; text-align: center; color: var(--fg-faint); user-select: none; }
.diff__text { color: var(--fg-muted); }
.diff__line--add .diff__text { color: var(--fg); }
.diff__line--hunk { margin: 4px 0; border-block: 1px solid var(--line-soft); background: var(--bg-hover); }
.diff__line--hunk .diff__text, .diff__line--hunk .diff__sign { color: var(--fg-faint); }
.diff__line--add { background: var(--diff-add-bg); }
.diff__line--add .diff__sign { color: var(--diff-add-fg); }
.diff__line--del { background: var(--diff-del-bg); }
.diff__line--del .diff__sign { color: var(--diff-del-fg); }
</style>
