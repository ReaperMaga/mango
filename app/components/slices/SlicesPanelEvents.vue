<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import type { EventRow } from '~/slices/view'

/** What happened, newest first. */
const props = defineProps<{ run: SliceRun; events: EventRow[]; now: number }>()
const { t, event, ago } = useSliceWords(() => props.run.projectPath)
const FEW = 60
const all = ref(false)
const shown = computed(() => (all.value ? props.events : props.events.slice(0, FEW)))
</script>

<template>
  <div>
    <SlicesPanelHead :title="t('slices.menu.happened')" />
    <ol class="ev">
      <li v-for="e in shown" :key="`${e.at} ${e.event.kind} ${e.event.slice ?? ''}`">
        <span class="ev__t">{{ event(e) }}</span><time class="m-small m-quiet">{{ ago(e.at, now) }}</time>
        <SlicesFold v-if="e.event.detail" class="ev__d m-small m-quiet" :text="e.event.detail" :lines="2" />
      </li>
    </ol>
    <button v-if="shown.length < events.length" type="button" class="m-row m-row--flat m-row--end0 m-quiet" @click="all = true">{{ t('slices.allOfIt') }}</button>
  </div>
</template>

<style scoped>
.ev { margin: 8px 0 0; padding: 0; list-style: none; color: var(--fg-muted); --fold-line: var(--lh-xs); }
.ev li { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 16px; align-items: baseline; min-height: var(--h-row); padding: 4px 8px; }
.ev__t { overflow-wrap: anywhere; text-wrap: pretty; }
.ev time { white-space: nowrap; }
.ev__d { grid-column: 1 / -1; }
</style>
