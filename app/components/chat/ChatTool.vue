<script setup lang="ts">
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
import { chatRowsKey } from '~/composables/chatRows'

type ToolPart = Extract<Part, { type: 'tool' }>
/** One thing the agent did: what kind, on what, and how it ended. The row opens its output or its diff. */
const props = defineProps<{ part: ToolPart }>()
const { t } = useI18n()
const rows = inject(chatRowsKey, null)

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
 * What the row says: the verb, then the command (without a `cd` into the chat's folder), path or address. The
 * call's own description, when its CLI gave one, is the row's tooltip.
 */
const text = computed(() => {
  const p = props.part
  const target = p.tool === 'bash' ? stripCd(p.target, rows?.folders.value ?? []) : p.target
  return {
    verb: p.label ? toolLabel(p.label) : t(`chat.tool.${p.status === 'running' ? 'doing' : 'done'}.${p.tool}`),
    target: target || p.description || '',
    title: [p.description, target].filter(Boolean).join('\n'),
    // An 'other' tool's subject (a sub-agent's task, a plan's step) is prose; the rest is machine text.
    mono: p.tool !== 'other' && !!target,
  }
})

const counts = computed(() => lineCounts(props.part.summary))
/** What the call opened: its number, and its checks when they are known (never read just for this). */
const made = computed(() => created.value.map((it) => {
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
  return { it, note }
}))

/** A state's tone as one of the status inks. */
const INK: Record<string, string> = { pending: 'is-run', running: 'is-run', failure: 'is-fail', error: 'is-fail', success: 'is-done', done: 'is-done' }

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
  <div>
    <!-- The whole line opens the detail; its button carries the keyboard and the state. -->
    <div class="step" :class="{ can: expandable }" @click="toggle">
      <component
        :is="expandable ? 'button' : 'span'"
        :type="expandable ? 'button' : undefined"
        class="tool"
        :aria-expanded="expandable ? open : undefined"
        :title="text.title || undefined"
      >
        <span class="step__v" :class="{ 'is-run': part.status === 'running' }">{{ text.verb }}</span>
        <component :is="text.mono ? 'code' : 'span'" class="m-cut" :class="{ 'm-mono': text.mono }">{{ text.target }}</component>
      </component>
      <span v-if="counts" class="step__e tabular">+{{ counts.add }}{{ counts.del !== null ? ` −${counts.del}` : '' }}</span>
      <span v-else-if="part.summary" class="step__e tabular" :class="{ 'is-fail': part.status === 'error' }">{{ toolSummary(part.summary) }}</span>
      <span v-else-if="part.status === 'error'" class="step__e is-fail">{{ t('chat.tool.summary.failed') }}</span>
      <UiButton v-for="m in made" :key="m.it.key" variant="ghost" size="sm" class="tool__go" :title="showTitle(m.it)" @click.stop="showCreated(m.it)">
        <span class="tabular">{{ itemNumber(m.it) }}<span v-if="m.note" :class="INK[m.note.tone]"> · {{ m.note.text }}</span></span>
      </UiButton>
      <UiButton v-if="child" variant="ghost" size="sm" class="tool__go" :title="t('chat.tool.openSub', { title: child.title })" @click.stop="threads.show(child.id)">{{ t('common.actions.open') }}</UiButton>
    </div>

    <ul v-if="part.images?.length" class="tool__images" :aria-label="t('chat.tool.images')">
      <li v-for="(img, i) in part.images" :key="img.id">
        <button type="button" :aria-label="t('chat.view', { name: img.name })" :title="img.name" @click="openImage(part.images!, i)">
          <img v-if="img.thumb" :src="img.thumb" alt="">
        </button>
      </li>
    </ul>

    <div v-if="open && part.diff?.length" class="m-code m-code--in tool__out diff selectable" role="table" :aria-label="t('chat.tool.diff')">
      <div v-for="(l, i) in part.diff" :key="i" class="diff__line" :class="`is-${l.kind}`" role="row">
        <span class="diff__sign" aria-hidden="true">{{ l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : l.kind === 'hunk' ? '⋯' : ' ' }}</span>
        <span>{{ l.text || ' ' }}</span>
      </div>
    </div>
    <pre v-else-if="open && part.output" class="m-code m-code--in tool__out selectable">{{ part.output }}</pre>
  </div>
</template>

<style scoped>
.can { cursor: pointer; }
.tool { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0; text-align: left; border-radius: var(--radius-xs); }
.tool > .m-cut { color: var(--fg); }
/* Its words, not its hover fill, end on the text edge. */
.tool__go { margin-right: -8px; }
.tool__go + .tool__go { margin-left: 0; }
/* Output: its text on the text edge, its box half way out. */
.tool__out { margin: 4px 12px 8px; }
.tool__images { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 8px; padding: 0 24px; list-style: none; }
.tool__images button { display: block; height: 80px; max-width: 200px; overflow: hidden; border: 1px solid var(--line); border-radius: var(--radius-sm); cursor: zoom-in; }
.tool__images button:hover { border-color: var(--line-strong); }
.tool__images img { display: block; height: 100%; max-width: 100%; object-fit: cover; }
.diff { padding: 7px 0; white-space: pre; }
.diff__line { display: flex; min-width: max-content; padding-right: 12px; }
.diff__sign { flex: none; width: 24px; padding-left: 11px; color: var(--fg-subtle); user-select: none; }
.is-add { background: var(--diff-add-bg); color: var(--fg); }
.is-add .diff__sign { color: var(--diff-add-fg); }
.is-del { background: var(--diff-del-bg); }
.is-del .diff__sign { color: var(--diff-del-fg); }
.is-hunk { color: var(--fg-subtle); }
</style>
