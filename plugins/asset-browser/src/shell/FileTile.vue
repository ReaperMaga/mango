<script setup lang="ts">
import { computed } from 'vue'
import type { Entry } from '../model.ts'
import { kindOf } from '../store/kinds.ts'
import FileName from '../ui/FileName.vue'
import Icon from '../ui/Icon.vue'
import { useThumb } from './thumb.ts'
import { detailOf, KIND_ICON, onGround } from './words.ts'

/** A file in the grid: its picture, its name, what it is. One tile shows many files, one after another, as the grid scrolls. */
const props = defineProps<{ collectionKey: string; entry: Entry; picture: number; naming: boolean }>()
const { url, info, waiting } = useThumb(() => props.collectionKey, () => props.entry)
const kind = computed(() => kindOf(props.entry.name))
const detail = computed(() => detailOf(props.entry, info.value))
</script>

<template>
  <div class="ab-tile" :title="entry.name">
    <div class="ab-tile__pic" :class="{ 'is-model': onGround(kind) }" :style="{ height: `${picture}px` }">
      <img v-if="url" :src="url" alt="" draggable="false" decoding="async">
      <Icon v-else :name="KIND_ICON[kind]" class="ab-tile__icon" :class="{ 'is-waiting': waiting }" />
    </div>
    <FileName v-if="!naming" :name="entry.name" class="ab-tile__name" />
    <slot v-else />
    <span class="ab-tile__detail m-cut tabular">{{ detail }}</span>
  </div>
</template>

<style scoped>
.ab-tile { display: flex; flex-direction: column; height: 100%; padding: 8px; }
.ab-tile__pic { flex: none; display: grid; place-items: center; margin-bottom: 6px; border-radius: var(--radius-sm); background: var(--bg-inset); overflow: hidden; }
.ab-tile__pic.is-model { background: var(--ab-ground); }
.ab-tile__pic img { width: 100%; height: 100%; object-fit: contain; }
.ab-tile__icon { width: 24px; height: 24px; stroke-width: 1.5; color: var(--fg-subtle); }
/* A picture is on its way: nothing at first, as most are there at once, then a faint sign of it. */
.ab-tile__icon.is-waiting { opacity: 0; animation: ab-tile-wait var(--dur-med) var(--ease-out) 400ms forwards; }
@keyframes ab-tile-wait { to { opacity: 0.35; } }
.ab-tile__name { font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg); }
.ab-tile__detail { font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
</style>
