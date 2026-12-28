<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { usePlanner } from '../context.ts'
import type { PluginMenuRow } from '../host.ts'
import type { Collection, Item } from '../model.ts'
import { startChat } from '../item/chats.ts'
import ItemBody from '../item/ItemBody.vue'
import Icon from '../ui/Icon.vue'
import { isImage, nodeName } from '../workspace.ts'
import type { WorkspaceActions } from './actions.ts'
import { paintCover } from './landscape.ts'

const props = defineProps<{ node: Collection; item: Item; actions: WorkspaceActions }>()
const planner = usePlanner()
const { store, mango } = planner
const { Textarea, Button, IconButton, ThreadDot } = mango.ui.components
const readOnly = computed(() => store.statusOf(props.node.id).readonly)
const title = ref<{ focus(): void }>()
const body = ref<InstanceType<typeof ItemBody>>()
const cover = computed(() => props.node.workspace?.cover)
const art = ref<HTMLCanvasElement>()
watch([art, cover], () => {
  if (art.value && cover.value && !isImage(cover.value)) paintCover(art.value, cover.value)
}, { flush: 'post' })
onMounted(() => { if (!props.node.name && !readOnly.value) void nextTick(() => title.value?.focus()) })
onBeforeUnmount(() => void store.flush())
const linked = computed(() => props.item.chats.map(id => ({ id, title: mango.chat.get(id)?.title ?? 'Missing chat' })))
const edited = computed(() => new Date(Math.max(props.node.updatedAt, props.item.updatedAt)).toLocaleString(undefined, {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
}))
function setTitle(value: string) {
  store.updateCollection(props.node.id, { name: value.replace(/[\r\n]+/g, ' ') }, { defer: true })
}
function moreRows(): PluginMenuRow[] {
  const { node, item } = props
  return [
    { label: 'Start a chat', icon: 'message-square-plus', onSelect: () => { startChat(planner, node, item) } },
    ...(mango.orchestrator ? [{
      label: mango.orchestrator.label, icon: 'network', onSelect: () => mango.orchestrator.openDraft({
        id: node.id + ':' + item.id, title: node.name, goal: [node.name, item.body].filter(Boolean).join('\n\n'),
        projectPath: node.scope.kind === 'project' ? node.scope.path : undefined,
      }),
    }] : []),
    { label: body.value?.asMarkdown ? 'Edit as rich text' : 'Edit as Markdown', icon: 'code', onSelect: () => body.value?.toggle() },
    { label: 'Copy as Markdown', icon: 'copy', onSelect: () => {
      void navigator.clipboard.writeText('# ' + nodeName(node) + '\n\n' + item.body).then(() => mango.ui.toast({ title: 'Copied as Markdown' }), () => mango.ui.toast({ title: 'Could not copy this page', kind: 'error' }))
    } },
  ]
}
function chats(at: HTMLElement) {
  const { node, item } = props
  const rows: PluginMenuRow[] = [moreRows()[0]!]
  if (!readOnly.value) {
    for (const chat of mango.chat.list(store.projectPath.value ?? undefined).filter(t => !item.chats.includes(t.id))) {
      rows.push({ label: chat.title || 'Untitled', icon: 'link', group: rows.length === 1 ? 'Link a chat' : undefined, onSelect: () => store.linkChat(node.id, item.id, chat.id) })
    }
  }
  void mango.ui.contextMenu(at, rows)
}
defineExpose({ moreRows })
</script>

<template>
  <article class="ws-document pl-page__scroll" :aria-label="nodeName(node)">
    <div class="ws-paper">
      <div v-if="cover" class="ws-cover">
        <img v-if="isImage(cover)" :src="cover" alt="">
        <canvas v-else ref="art" role="img" aria-label="Mountain landscape" />
        <component :is="Button" v-if="!readOnly" size="sm" @click="(e: MouseEvent) => actions.chooseCover(node, e.currentTarget as HTMLElement)">Change cover</component>
      </div>
      <div v-else-if="!readOnly" class="ws-customize" :class="{ 'is-hidden': node.name }">
        <component :is="Button" variant="ghost" size="sm" @click="(e: MouseEvent) => actions.chooseCover(node, e.currentTarget as HTMLElement)"><Icon name="image-plus" />Add cover</component>
        <component :is="Button" variant="ghost" size="sm" @click="(e: MouseEvent) => actions.chooseIcon(node.id, e.currentTarget as HTMLElement)"><Icon name="shapes" />Change icon</component>
      </div>
      <component :is="Textarea" ref="title" class="ws-title" :model-value="node.name" :readonly="readOnly" aria-label="Page title" placeholder="Untitled" :rows="1" :grow="8"
        @update:model-value="setTitle" @keydown.enter.prevent="body?.edit()" @blur="store.flush()" />
      <div class="ws-meta">
        <span>{{ readOnly ? 'Read only' : 'Edited ' + edited }}</span>
        <component :is="Button" variant="ghost" size="sm" @click="(e: MouseEvent) => chats(e.currentTarget as HTMLElement)"><Icon name="message-square" />Chat</component>
        <component :is="Button" v-if="mango.orchestrator" variant="ghost" size="sm" @click="moreRows()[1]?.onSelect?.()"><Icon name="network" />Orchestrator</component>
      </div>
      <div v-for="chat in linked" :key="chat.id" class="ws-linked">
        <button class="m-row" @click="mango.chat.get(chat.id) && mango.chat.show(chat.id)">
          <component :is="ThreadDot" :thread-id="chat.id" /><span class="m-cut">{{ chat.title }}</span>
        </button>
        <component :is="IconButton" v-if="!readOnly" label="Unlink chat" @click="store.unlinkChat(node.id, item.id, chat.id)"><Icon name="unlink" /></component>
      </div>
      <ItemBody ref="body" :collection="node" :item="item" :readonly="readOnly" @leave="title?.focus()" />
    </div>
  </article>
</template>

<style scoped>
.ws-document { flex: 1; min-height: 0; overflow: auto; container: paper / inline-size; }
.ws-paper { position: relative; width: min(100%, var(--col)); margin: 0 auto; padding: 24px 24px 80px; }
.ws-cover { position: relative; margin-bottom: 16px; }
.ws-cover :is(canvas, img) { display: block; width: 100%; aspect-ratio: 5.4; min-height: 96px; object-fit: cover; border-radius: var(--radius-lg); }
.ws-cover :deep(.btn) { position: absolute; bottom: 12px; right: 12px; opacity: 0; }
.ws-cover:is(:hover, :focus-within) :deep(.btn) { opacity: 1; }
.ws-customize { display: flex; margin: 0 -8px 8px; }
.ws-customize.is-hidden { opacity: 0; }
.ws-customize:is(:hover, :focus-within), .ws-paper:has(.ws-title:hover) .ws-customize { opacity: 1; }
.ws-title.m-box { background: none; border: 0; padding: 0; border-radius: 0; }
.ws-title :deep(textarea) { font: var(--strong) calc(var(--text-xl) * 1.6)/var(--h-bar) var(--font-ui); letter-spacing: -0.03em; overflow-wrap: anywhere; }
.ws-meta, .ws-linked { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ws-meta { margin-block: 4px; color: var(--fg-subtle); font-size: var(--text-xs); }
.ws-meta :deep(.btn) { font-size: var(--text-xs); gap: 6px; }
.ws-meta :deep(.btn svg) { width: 14px; height: 14px; }
.ws-linked { flex-wrap: nowrap; margin-left: -8px; }
.ws-linked .m-row { flex: 1; min-width: 0; }
.ws-paper > :deep(.pl-body) { margin-inline: -8px; }
@container paper (max-width: 640px) {
  .ws-paper { padding: 16px 24px 56px; }
  .ws-title :deep(textarea) { font-size: var(--text-xl); line-height: var(--h-ctl); }
}
</style>
