<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import AssetDetails from '../dialogs/AssetDetails.vue'
import type { PluginMenuRow } from '../host.ts'
import type { Entry } from '../model.ts'
import FilePreview from '../preview/FilePreview.vue'
import type { Contents } from '../store/index.ts'
import { strings } from '../strings.ts'
import { formatSize } from '../ui/format.ts'
import { useHost } from '../ui/host.ts'
import Icon from '../ui/Icon.vue'
import { isMod } from '../ui/keys.ts'
import type { Actions } from './actions.ts'
import { usePreview } from './preview.ts'

/** What is selected: one file with how it looks and what is next, a folder, or several together. */
const props = defineProps<{ collectionKey: string; contents: Contents; entries: Entry[]; actions: Actions; rows: () => PluginMenuRow[] }>()
const emit = defineEmits<{ open: [entry: Entry]; close: []; remove: [] }>()
const host = useHost()
const { Button, IconButton } = host.components

const one = computed(() => (props.entries.length === 1 ? props.entries[0]! : null))
const file = computed(() => (one.value?.kind === 'file' ? one.value : null))
const { bound, learned } = usePreview(() => props.collectionKey, () => file.value, 'side')

/** Someone walking through with the arrow keys passes most of them: what is known of a file is laid out for the one they stay on. */
const settled = shallowRef<Entry | null>(one.value)
let timer: ReturnType<typeof setTimeout> | undefined
watch(one, (now, was) => {
  clearTimeout(timer)
  if (!now || now.id === was?.id || now.kind !== was?.kind) settled.value = now
  else timer = setTimeout(() => { settled.value = one.value }, 90)
})
onBeforeUnmount(() => clearTimeout(timer))

const together = computed(() => {
  const all = props.contents.subtree(props.entries.map(e => e.id))
  let files = 0
  let bytes = 0
  for (const id of all) {
    const e = props.contents.entry(id)
    if (e?.kind === 'file') {
      files++
      bytes += e.size
    }
  }
  return { files, bytes }
})

const more = ref<{ $el: HTMLElement } | null>(null)
const menu = () => { if (more.value) void host.menu(more.value.$el, props.rows()) }
function open(e: MouseEvent) {
  if (!one.value) return
  if (e.button === 1 || isMod(host, e)) props.actions.openTab(one.value)
  else emit('open', one.value)
}
</script>

<template>
  <div class="ab-sel">
    <div v-if="bound" class="ab-sel__preview"><FilePreview v-bind="bound" :importable="!!one && actions.unpacks(one)" @info="learned" @import="one && actions.unpack(one)" /></div>
    <header class="ab-sel__head">
      <h2 v-if="one" class="ab-sel__name selectable">{{ one.name }}</h2>
      <h2 v-else class="ab-sel__name">{{ strings.selected(entries.length) }}</h2>
      <component :is="IconButton" :label="strings.close" shortcut="Esc" @click="emit('close')"><Icon name="x" /></component>
    </header>
    <p v-if="!one" class="ab-sel__sum tabular">{{ strings.together(strings.files(together.files), formatSize(together.bytes)) }}</p>
    <div class="ab-sel__acts">
      <component :is="Button" v-if="one" size="sm" @click="open" @auxclick="open">{{ strings.open }}</component>
      <component :is="Button" size="sm" :aria-haspopup="actions.savesTo()" @click="actions.saveFrom($event.currentTarget, entries)">{{ strings.save }}</component>
      <component :is="Button" v-if="!one && actions.editable()" size="sm" variant="danger" @click="emit('remove')">{{ strings.delete }}</component>
      <component :is="IconButton" v-if="one" ref="more" :label="strings.more" aria-haspopup="menu" @click="menu"><Icon name="ellipsis" /></component>
    </div>
    <div v-if="settled && one" class="ab-sel__details m-scroll"><AssetDetails :collection-key="collectionKey" :entry="settled" /></div>
  </div>
</template>

<style scoped>
.ab-sel { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; container: side / size; }
.ab-sel__preview { flex: none; display: flex; height: clamp(240px, min(100cqw + 40px, 55cqh), 720px); border-bottom: 1px solid var(--line-soft); }
.ab-sel__head { flex: none; display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px 0 16px; }
.ab-sel__name { flex: 1; min-width: 0; margin: 4px 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.ab-sel__sum { flex: none; margin: 0; padding: 0 16px; color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); }
.ab-sel__acts { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 16px 12px; }
.ab-sel__details { flex: 1; padding: 0 0 8px 8px; }
</style>
