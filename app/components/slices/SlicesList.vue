<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import { rowsOf, sliceButtons } from '~/slices/view'
import { plain } from '~/slices/words'
import { useSlices } from '~/stores/slices'

/** The slices while they are built, with what each is doing. */
const props = defineProps<{ run: SliceRun; asking: string[]; now: number }>()
const slices = useSlices()
const { t, row } = useSliceWords(() => props.run.projectPath)
const { open, items } = useSliceActs(() => props.run)
const rows = computed(() => rowsOf(props.run, props.asking).map(r => ({
  ...r, says: row(r, props.now), more: items(sliceButtons(props.run, props.run.slices.find(s => s.id === r.id)!)),
})))
const chosen = computed(() => { const at = slices.selected[props.run.id]; return at?.check ? undefined : at?.slice })
</script>

<template>
  <ul class="li">
    <li v-for="r in rows" :key="r.id" class="li__r" :class="[`is-${r.group}`, { 'is-on': chosen === r.id }]">
      <UiRipenessDot :status="r.dot" aria-hidden="true" />
      <button type="button" class="li__o" :aria-label="`${r.title}, ${plain(r.says)}`" :aria-current="chosen === r.id || undefined" @click="open({ slice: r.id })">
        <span class="li__t m-cut" :title="r.title">{{ r.title }}</span>
        <span class="li__s m-cut tabular" :title="plain(r.says)"><SlicesText :said="r.says" /></span>
      </button>
      <OrchestratorMore v-if="r.more.length" class="li__more" :items="r.more" :label="t('slices.moreFor', { title: r.title })" />
    </li>
  </ul>
</template>

<style scoped>
.li { margin: 0; padding: 0; list-style: none; }
.li__r { position: relative; display: grid; grid-template-columns: 16px minmax(0, 1fr); column-gap: 8px; align-items: center; min-height: var(--h-ctl); margin: 0 12px; padding: 0 12px; border-radius: var(--radius-sm); }
.li__r:hover { background: var(--bg-hover); }
.li__r.is-on { background: var(--bg-active); }
.li__r > .ripe { pointer-events: none; }
.li__o { display: grid; grid-template-columns: minmax(0, 1fr) fit-content(50%); column-gap: 24px; align-items: baseline; min-height: var(--h-ctl); align-content: center; text-align: left; }
/* The whole row is pressed, but for its menu. */
.li__o::after { content: ''; position: absolute; inset: 0; border-radius: var(--radius-sm); }
.li__o:focus-visible { outline: 0; }
.li__o:focus-visible::after { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.li__s { color: var(--fg-subtle); }
:is(.is-needs, .is-work) .li__s { color: var(--fg-muted); }
:is(.is-next, .is-landed, .is-left) .li__t { color: var(--fg-muted); }
.is-on .li__s { color: var(--fg-muted); }
/* The menu takes the end of the row, and what stands there makes room. */
.li__more { position: absolute; z-index: 1; top: 2px; right: 2px; opacity: 0; }
.li__r:is(:hover, :focus-within, :has([aria-expanded='true'])) .li__more { opacity: 1; }
.li__r:is(:hover, :focus-within, :has([aria-expanded='true'])) .li__o:has(+ .li__more) { padding-right: 24px; }
@container run (max-width: 600px) {
  .li__r { min-height: var(--h-two); align-items: start; padding: 6px 12px; }
  .li__r > .ripe { margin-top: 2px; }
  .li__o { grid-template-columns: minmax(0, 1fr); }
  .li__s { font-size: var(--text-xs); line-height: var(--lh-xs); }
}
</style>
