<script setup lang="ts">
import type { Entry } from '../model.ts'
import { strings } from '../strings.ts'
import Icon from '../ui/Icon.vue'
import { DROP, type Drags } from './drag.ts'

/** The row over the files of a folder: which one it is, or, while something is searched for, whether only in it. */
const props = defineProps<{ name: string; trail: Entry[]; drags: Drags; searching: boolean; everywhere: boolean }>()
const emit = defineEmits<{ go: [folder: string | null]; 'update:everywhere': [on: boolean] }>()
const isTarget = (id: string) => props.drags.now.value?.target === id
</script>

<template>
  <div v-if="searching" class="m-bar" role="group" :aria-label="strings.search">
    <button type="button" class="m-tab is-short" :class="{ 'is-on': everywhere }" :aria-pressed="everywhere" @click="emit('update:everywhere', true)">{{ strings.everywhere }}</button>
    <button type="button" class="m-tab is-short" :class="{ 'is-on': !everywhere }" :aria-pressed="!everywhere" @click="emit('update:everywhere', false)"><span class="m-cut ab-path__in">{{ strings.inFolder(trail.at(-1)!.name) }}</span></button>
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
.ab-path__in { max-width: 220px; }
.ab-path__part { display: flex; flex: 0 1 auto; min-width: 28px; height: var(--h-row); align-items: center; padding: 0 8px; border-radius: var(--radius-sm); color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); }
/* The folder one is in keeps its name before those above it. */
.ab-path__part.is-here { flex-shrink: 0.2; color: var(--fg); }
.ab-path__part:hover { background: var(--bg-hover); color: var(--fg); }
.ab-path__part:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
.ab-path__part.is-target { background: var(--accent-soft); color: var(--fg); outline: 1px solid var(--accent-line); outline-offset: -1px; }
.ab-path__sep { width: 14px; height: 14px; margin: 0 -4px; color: var(--fg-subtle); }
</style>
