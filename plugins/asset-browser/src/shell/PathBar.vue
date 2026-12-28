<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import type { Entry } from '../model.ts'
import { strings } from '../strings.ts'
import { useHost } from '../ui/host.ts'
import Icon from '../ui/Icon.vue'
import { DROP, type Drags } from './drag.ts'

/** The row under the header, when there is something to say: which folder this is, or what is searched for and where. */
const props = defineProps<{ name: string; trail: Entry[]; drags: Drags; searching: boolean; query: string; everywhere: boolean; found: number | null }>()
const emit = defineEmits<{ go: [folder: string | null]; 'update:query': [text: string]; 'update:everywhere': [on: boolean]; close: []; 'to-files': [] }>()
const { Search, IconButton } = useHost().components

const field = ref<{ focus(): void; select(): void } | null>(null)
async function focus() {
  await nextTick()
  field.value?.focus()
  field.value?.select()
}
onMounted(() => { if (props.searching) void focus() })
function onKey(e: KeyboardEvent) {
  // Escape empties the field first (the field's own doing), then puts it away.
  if (e.key === 'Escape' && !props.query) emit('close')
  else if (e.key === 'ArrowDown' || e.key === 'Enter') emit('to-files')
  else return
  e.preventDefault()
  e.stopPropagation()
}
const isTarget = (id: string) => props.drags.now.value?.target === id
defineExpose({ focus })
</script>

<template>
  <div v-if="searching" class="m-bar ab-find" role="search">
    <component :is="Search" ref="field" row class="ab-find__field" :label="strings.searchIn(name)" :model-value="query" @update:model-value="(t: string) => emit('update:query', t)" @keydown="onKey" />
    <template v-if="trail.length">
      <button type="button" class="m-tab is-short" :class="{ 'is-on': !everywhere }" :aria-pressed="!everywhere" @click="emit('update:everywhere', false)"><span class="m-cut ab-find__in">{{ strings.inFolder(trail.at(-1)!.name) }}</span></button>
      <button type="button" class="m-tab is-short" :class="{ 'is-on': everywhere }" :aria-pressed="everywhere" @click="emit('update:everywhere', true)">{{ strings.everywhere }}</button>
    </template>
    <span v-if="found !== null" class="ab-find__n tabular" role="status">{{ strings.found(found) }}</span>
    <div class="m-bar__e"><component :is="IconButton" :label="strings.closeSearch" @click="emit('close')"><Icon name="x" /></component></div>
  </div>
  <nav v-else class="m-bar ab-path" :aria-label="strings.path">
    <button type="button" class="ab-path__part" :class="{ 'is-target': isTarget('') }" :[DROP]="''" @click="emit('go', null)"><span class="m-cut">{{ name }}</span></button>
    <template v-for="(f, i) in trail" :key="f.id">
      <Icon name="chevron-right" class="ab-path__sep" />
      <button
        type="button"
        class="ab-path__part"
        :class="{ 'is-here': i === trail.length - 1, 'is-target': isTarget(f.id) }"
        :aria-current="i === trail.length - 1 ? 'page' : undefined"
        :[DROP]="f.id"
        :title="f.name"
        @click="emit('go', f.id)"
      ><span class="m-cut">{{ f.name }}</span></button>
    </template>
  </nav>
</template>

<style scoped>
.ab-find { gap: 8px; }
.ab-find .m-tab + .m-tab { margin-left: -6px; }
.ab-find__field { flex: 0 1 320px; min-width: 120px; }
.ab-find__in { max-width: 140px; }
/* The field gives way first. */
.ab-find__n { flex: 0 0.01 auto; min-width: 0; overflow: hidden; color: var(--fg-subtle); font-size: var(--text-xs); white-space: nowrap; }
.ab-path__part { display: flex; flex: 0 1 auto; min-width: 28px; height: var(--h-row); align-items: center; padding: 0 8px; border-radius: var(--radius-sm); color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); }
/* The folder one is in keeps its name before those above it. */
.ab-path__part.is-here { flex-shrink: 0.2; color: var(--fg); }
.ab-path__part:hover { background: var(--bg-hover); color: var(--fg); }
.ab-path__part:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
.ab-path__part.is-target { background: var(--accent-soft); color: var(--fg); outline: 1px solid var(--accent-line); outline-offset: -1px; }
.ab-path__sep { width: 14px; height: 14px; margin: 0 -4px; color: var(--fg-subtle); }
</style>
