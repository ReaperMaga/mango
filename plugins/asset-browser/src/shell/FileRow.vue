<script setup lang="ts">
import { computed } from 'vue'
import type { Entry } from '../model.ts'
import { kindOf } from '../store/kinds.ts'
import { strings } from '../strings.ts'
import { formatSize } from '../ui/format.ts'
import FileName from '../ui/FileName.vue'
import FolderIcon from '../ui/FolderIcon.vue'
import Icon from '../ui/Icon.vue'
import { useThumb } from './thumb.ts'
import { dateOf, detailOf, KIND_ICON, onGround } from './words.ts'

/** A file or a folder in the list. `where`: the folders it is in, when a search found it. */
const props = defineProps<{ collectionKey: string; entry: Entry; files: number; where: string; by: boolean; naming: boolean }>()
const { url, info } = useThumb(() => props.collectionKey, () => props.entry)
const folder = computed(() => props.entry.kind === 'folder')
const detail = computed(() => (folder.value ? strings.files(props.files) : detailOf(props.entry, info.value, true)))
</script>

<template>
  <div class="ab-cols ab-row">
    <span class="ab-row__pic" :class="{ 'is-pic': url, 'is-model': url && onGround(kindOf(entry.name)) }">
      <FolderIcon v-if="folder" />
      <img v-else-if="url" :src="url" alt="" draggable="false" decoding="async">
      <Icon v-else :name="KIND_ICON[kindOf(entry.name)]" />
    </span>
    <span class="ab-row__name">
      <FileName v-if="!naming" :name="entry.name" :title="entry.name" />
      <slot v-else />
      <span v-if="where && !naming" class="ab-row__where m-cut" :title="where">{{ where }}</span>
    </span>
    <span class="ab-cols__detail m-cut tabular">{{ detail }}</span>
    <span class="ab-cols__size tabular">{{ folder ? '' : formatSize(entry.size) }}</span>
    <span class="ab-cols__date m-cut tabular">{{ dateOf(entry.updatedAt) }}</span>
    <span v-if="by" class="ab-cols__by m-cut">{{ entry.by }}</span>
  </div>
</template>

<style scoped>
.ab-row { height: 100%; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.ab-row__pic { display: grid; place-items: center; width: 20px; height: 20px; border-radius: var(--radius-xs); overflow: hidden; }
.ab-row__pic.is-pic { background: var(--bg-inset); }
.ab-row__pic.is-model { background: var(--ab-ground); }
.ab-row__pic img { width: 20px; height: 20px; object-fit: contain; }
.ab-row__name { display: flex; align-items: baseline; gap: 8px; min-width: 0; color: var(--fg); font-size: var(--text-sm); line-height: var(--lh-sm); }
.ab-row__where { flex: 1 1000 auto; min-width: 0; color: var(--fg-subtle); font-size: var(--text-xs); }
</style>
