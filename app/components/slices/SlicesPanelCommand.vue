<script setup lang="ts">
import { passed } from '~/slices/record'
import type { CommandRow } from '~/slices/detail'
import type { SliceRun } from '~/types/slices'

/** A command every slice has to pass, or that something stays true with: how it went, and behind it what it printed. */
const props = defineProps<{ run: SliceRun; row: CommandRow; now: number }>()
const { t, result } = useSliceWords(() => props.run.projectPath)
const text = computed(() => (props.row.kind === 'kept' ? t('slices.side.kept', { text: props.row.text ?? '' }) : props.row.kind === 'setup' ? t('slices.edit.setup') : ''))
const good = computed(() => passed(props.row.run))
/** One that failed before, or on a version that is gone, says nothing about now. */
const fails = computed(() => !!props.row.run && !good.value && !props.row.broken && !props.row.old)
const says = computed(() => [result(props.row, props.now), props.row.on && !good.value ? t('slices.side.onSlice', { title: props.row.on.title }) : ''].filter(Boolean).join(', '))
</script>

<template>
  <SlicesPanelRow :title="text || row.command" :code="!text" :note="says" :tone="fails ? 'is-fail' : undefined" :done="good && !row.old">
    <div class="cd">
      <code v-if="text" class="selectable">{{ row.command }}</code>
      <SlicesOutput v-if="row.run" :run="row.run" />
    </div>
  </SlicesPanelRow>
</template>

<style scoped>
.cd { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0 8px 4px; }
.cd code { overflow-wrap: anywhere; }
</style>
