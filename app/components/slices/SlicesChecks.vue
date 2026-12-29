<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import { checkRows } from '~/slices/view'
import { plain } from '~/slices/words'
import { useSlices } from '~/stores/slices'

/** What must be true, with what stands behind it. `long`: the proof itself under each, once the run is about it. */
const props = defineProps<{ run: SliceRun; now: number; long?: boolean }>()
const { proof } = useSliceWords(() => props.run.projectPath)
const slices = useSlices()
const { open } = useSliceActs(() => props.run)
const rows = computed(() => checkRows(props.run).map(c => {
  const said = proof(c, props.now, props.long)
  // Not proven yet is what the empty mark says, while everything is still being built.
  return { ...c, said, shown: props.long || c.proof.code !== 'open' }
}))
const chosen = computed(() => slices.selected[props.run.id]?.check)
</script>

<template>
  <ul class="ch" :class="{ 'is-long': long }">
    <li v-for="c in rows" :key="c.id">
      <button type="button" class="ch__r" :class="{ 'is-on': chosen === c.id }" :aria-current="chosen === c.id || undefined" :aria-label="`${c.text}, ${plain(c.said)}`" @click="open({ slice: c.slice, check: c.id })">
        <UiRipenessDot :status="c.dot" aria-hidden="true" />
        <span class="ch__t">{{ c.text }}</span>
        <span v-if="c.shown" class="ch__s" :class="{ 'is-fail': c.dot === 'error', 'is-wait': c.proof.code === 'accepted' }" :title="plain(c.said)"><SlicesText :said="c.said" /></span>
      </button>
    </li>
  </ul>
</template>

<style scoped>
.ch { margin: 0; padding: 0; list-style: none; }
.ch__r { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: start; width: calc(100% - 24px); min-height: var(--h-ctl); margin: 0 12px; padding: 6px 12px; border-radius: var(--radius-sm); text-align: left; }
.ch__r:hover { background: var(--bg-hover); }
.ch__r.is-on { background: var(--bg-active); }
.ch__r:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
.ch__r > .ripe { margin-top: 2px; pointer-events: none; }
.ch__t { overflow-wrap: anywhere; text-wrap: pretty; }
/* While it is built, the slices are what is read first. */
.ch:not(.is-long) .ch__t { color: var(--fg-muted); }
.ch__s { max-width: 240px; margin-left: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ch__s:not(.is-fail, .is-wait) { color: var(--fg-subtle); }
.is-long .ch__r { grid-template-columns: 16px minmax(0, 1fr); }
.is-long .ch__s { grid-column: 2; max-width: none; margin: 0; white-space: normal; overflow-wrap: anywhere; font-size: var(--text-xs); line-height: var(--lh-lg); }
.ch__s :deep(code) { font-size: inherit; }
@container run (max-width: 600px) {
  .ch__r { grid-template-columns: 16px minmax(0, 1fr); }
  .ch__s { grid-column: 2; max-width: 100%; margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); }
}
</style>
