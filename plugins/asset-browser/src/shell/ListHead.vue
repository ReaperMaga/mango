<script setup lang="ts">
import type { Sort, SortBy } from '../store/index.ts'
import { strings } from '../strings.ts'
import Icon from '../ui/Icon.vue'

/** The list's headings: a press sorts by one, another turns it around. */
const props = defineProps<{ sort: Sort; by: boolean }>()
const emit = defineEmits<{ sort: [sort: Sort] }>()

const HEADS: { by: SortBy; label: string; class: string }[] = [
  { by: 'name', label: strings.name, class: 'ab-heads__name' },
  { by: 'kind', label: strings.details, class: 'ab-cols__detail' },
  { by: 'size', label: strings.size, class: 'ab-cols__size' },
  { by: 'date', label: strings.changed, class: 'ab-cols__date' },
]
// The largest and the latest are what one looks for.
const press = (by: SortBy) => emit('sort', { by, down: props.sort.by === by ? !props.sort.down : by === 'size' || by === 'date' })
</script>

<template>
  <div class="ab-cols ab-heads">
    <button
      v-for="h in HEADS"
      :key="h.by"
      type="button"
      class="ab-heads__b"
      :class="[h.class, { 'is-on': sort.by === h.by }]"
      :aria-label="`${strings.sortNamed(h.label)}${sort.by === h.by ? `, ${sort.down ? strings.descending : strings.ascending}` : ''}`"
      @click="press(h.by)"
    >
      <span class="m-cut">{{ h.label }}</span>
      <Icon v-if="sort.by === h.by" :name="sort.down ? 'arrow-down' : 'arrow-up'" />
    </button>
    <span v-if="by" class="ab-cols__by">{{ strings.by }}</span>
  </div>
</template>

<style scoped>
/* As wide as a row, which has the scrollbar's gutter beside it. */
.ab-heads { flex: none; height: var(--h-row); margin: 0 8px; border-bottom: 1px solid var(--line-soft); color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.ab-heads__b { display: flex; align-items: center; gap: 4px; min-width: 0; height: 100%; color: inherit; font: inherit; text-align: left; }
.ab-heads__name { grid-column: 1 / 3; }
.ab-heads__b:is(:hover, .is-on) { color: var(--fg); }
.ab-heads__b:focus-visible { outline-offset: -2px; }
.ab-heads__b svg { width: 12px; height: 12px; }
.ab-cols__size.ab-heads__b { justify-content: flex-end; }
</style>
