<script setup lang="ts">
import { computed } from 'vue'
import type { Color } from '../model.ts'
import { colorVar } from './colors.ts'

/** A select option: its name after a dot in its colour. `quiet`: in a line of values, where one without a colour needs no dot. `row`: the dot stands where a row's icon does. */
const props = defineProps<{ option: { name: string; color: Color }; quiet?: boolean; row?: boolean }>()
const dot = computed(() => (props.quiet && props.option.color === 'neutral' ? null : colorVar(props.option.color).dot))
</script>

<template>
  <span class="pl-tag" :class="{ 'is-row': row }" :title="option.name">
    <span v-if="dot" class="pl-tag__dot" :style="{ background: dot }" aria-hidden="true" />
    <span class="pl-tag__name">{{ option.name }}</span>
  </span>
</template>

<style scoped>
.pl-tag { display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; vertical-align: middle; }
.pl-tag__dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.pl-tag.is-row { gap: 12px; padding-left: 4px; }
.pl-tag__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
