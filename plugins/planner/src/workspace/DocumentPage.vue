<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { usePlanner } from '../context.ts'
import type { PluginMenuRow } from '../host.ts'
import { formatTag } from '../i18n/language.ts'
import type { Collection, Item } from '../model.ts'
import { startChat } from '../item/chats.ts'
import ItemBody from '../item/ItemBody.vue'
import { shell } from '../shell/strings.ts'
import { strings as main } from '../strings.ts'
import Icon from '../ui/Icon.vue'
import { isImage, nodeName } from '../workspace.ts'
import type { WorkspaceActions } from './actions.ts'
import { paintCover } from './landscape.ts'
import PageTitle from './PageTitle.vue'
import { strings } from './strings.ts'

const props = defineProps<{ node: Collection; item: Item; actions: WorkspaceActions }>()
const planner = usePlanner()
const { store, mango } = planner
const { Button, IconButton, ThreadDot } = mango.ui.components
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
const linked = computed(() => props.item.chats.map(id => ({ id, title: mango.chat.get(id)?.title ?? strings.missingChat })))
const edited = computed(() => new Date(Math.max(props.node.updatedAt, props.item.updatedAt)).toLocaleString(formatTag(), {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
}))
function setTitle(value: string) {
  store.updateCollection(props.node.id, { name: value }, { defer: true })
}
function moreRows(): PluginMenuRow[] {
  const { node, item } = props
  return [
    { label: strings.startChat, icon: 'message-square-plus', onSelect: () => { startChat(planner, node, item) } },
    ...(mango.orchestrator ? [{
      label: mango.orchestrator.label, icon: 'network', onSelect: () => mango.orchestrator.openDraft({
        id: node.id + ':' + item.id, title: node.name, goal: [node.name, item.body].filter(Boolean).join('\n\n'),
        projectPath: node.scope.kind === 'project' ? node.scope.path : undefined,
      }),
    }] : []),
    { label: body.value?.asMarkdown ? strings.editRich : strings.editMarkdown, icon: 'code', onSelect: () => body.value?.toggle() },
    { label: shell.copyMarkdown, icon: 'copy', onSelect: () => {
      void navigator.clipboard.writeText('# ' + nodeName(node) + '\n\n' + item.body).then(() => mango.ui.toast({ title: strings.copiedMarkdown }), () => mango.ui.toast({ title: strings.copyFailed, kind: 'error' }))
    } },
  ]
}
function chats(at: HTMLElement) {
  const { node, item } = props
  const rows: PluginMenuRow[] = [moreRows()[0]!]
  if (!readOnly.value) {
    for (const chat of mango.chat.list(store.projectPath.value ?? undefined).filter(t => !item.chats.includes(t.id))) {
      rows.push({ label: chat.title || main.untitled, icon: 'link', group: rows.length === 1 ? strings.linkChat : undefined, onSelect: () => store.linkChat(node.id, item.id, chat.id) })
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
        <canvas v-else ref="art" role="img" :aria-label="strings.landscape" />
        <component :is="Button" v-if="!readOnly" size="sm" @click="(e: MouseEvent) => actions.chooseCover(node, e.currentTarget as HTMLElement)">{{ strings.changeCover }}</component>
      </div>
      <div v-else-if="!readOnly" class="ws-customize" :class="{ 'is-hidden': node.name }">
        <component :is="Button" variant="ghost" size="sm" @click="(e: MouseEvent) => actions.chooseCover(node, e.currentTarget as HTMLElement)"><Icon name="image-plus" />{{ strings.addCover }}</component>
        <component :is="Button" variant="ghost" size="sm" @click="(e: MouseEvent) => actions.chooseIcon(node.id, e.currentTarget as HTMLElement)"><Icon name="shapes" />{{ strings.changeIcon }}</component>
      </div>
      <PageTitle ref="title" class="ws-title" :model-value="node.name" :readonly="readOnly" @update:model-value="setTitle" @enter="body?.edit()" @blur="store.flush()" />
      <div class="ws-meta">
        <span>{{ readOnly ? shell.readonly : strings.edited(edited) }}</span>
        <component :is="Button" variant="ghost" size="sm" @click="(e: MouseEvent) => chats(e.currentTarget as HTMLElement)"><Icon name="message-square" />{{ strings.chat }}</component>
        <component :is="Button" v-if="mango.orchestrator" variant="ghost" size="sm" @click="moreRows()[1]?.onSelect?.()"><Icon name="network" />{{ strings.orchestrator }}</component>
      </div>
      <div v-for="chat in linked" :key="chat.id" class="ws-linked">
        <button class="m-row" @click="mango.chat.get(chat.id) && mango.chat.show(chat.id)">
          <component :is="ThreadDot" :thread-id="chat.id" /><span class="m-cut">{{ chat.title }}</span>
        </button>
        <component :is="IconButton" v-if="!readOnly" :label="strings.unlinkChat" @click="store.unlinkChat(node.id, item.id, chat.id)"><Icon name="unlink" /></component>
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
.ws-meta, .ws-linked { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ws-meta { margin-block: 4px; color: var(--fg-subtle); font-size: var(--text-xs); }
.ws-meta :deep(.btn) { font-size: var(--text-xs); gap: 6px; }
.ws-meta :deep(.btn svg) { width: 14px; height: 14px; }
.ws-linked { flex-wrap: nowrap; margin-left: -8px; }
.ws-linked .m-row { flex: 1; min-width: 0; }
.ws-paper > :deep(.pl-body) { margin-inline: -8px; }
@container paper (max-width: 640px) {
  .ws-paper { padding: 16px 24px 56px; }
}
</style>
