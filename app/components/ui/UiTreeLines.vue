<script setup lang="ts">
import type { TreeLine } from '~/utils/treeLines'

/**
 * The tree lines of one row, drawn inside it: the row is `position: relative` (`m-row is-kid`, `m-it is-kid`) with its
 * depth in `--d`. `lines` come from `treeLines()`; a list with a single level can say `last` and `first` instead.
 */
const props = defineProps<{ lines?: TreeLine[]; first?: boolean; last?: boolean }>()
const drawn = computed<TreeLine[]>(() => props.lines ?? [{ level: 1, goes: !props.last, here: true, first: !!props.first }])
</script>

<template>
  <i v-for="l in drawn" :key="l.level" class="m-tw" :class="{ 'is-end': !l.goes, 'is-here': l.here, 'is-first': l.first }" :style="{ '--l': l.level }" aria-hidden="true" />
</template>
