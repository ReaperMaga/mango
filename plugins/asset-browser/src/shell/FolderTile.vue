<script setup lang="ts">
import { formatTag } from '../i18n/language.ts'
import type { Entry } from '../model.ts'
import FileName from '../ui/FileName.vue'
import FolderIcon from '../ui/FolderIcon.vue'

/** A folder in the grid: one line, and how many files are in it, all the way down. */
defineProps<{ entry: Entry; files: number; naming: boolean }>()
</script>

<template>
  <div class="ab-fold" :title="entry.name">
    <FolderIcon class="ab-fold__icon" />
    <FileName v-if="!naming" :name="entry.name" />
    <slot v-else />
    <span class="ab-fold__n tabular">{{ files.toLocaleString(formatTag()) }}</span>
  </div>
</template>

<style scoped>
.ab-fold { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: center; height: 100%; padding: 0 8px; color: var(--fg); font-size: var(--text-sm); line-height: var(--lh-sm); }
.ab-fold__icon { color: var(--fg-subtle); }
.ab-fold__n { color: var(--fg-subtle); font-size: var(--text-xs); }
</style>
