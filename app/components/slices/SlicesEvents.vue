<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { SliceRun } from '~/types/slices'
import { eventRows } from '~/slices/view'

/** What happened, newest first. Closed, it shows the newest line; most people never need more. */
const props = defineProps<{ run: SliceRun; now: number }>()
const { t, event, ago } = useSliceWords(() => props.run.projectPath)
const open = ref(false)
const rows = computed(() => eventRows(props.run).slice(0, open.value ? 100 : 1).map(e => ({ ...e, text: event(e), detail: e.event.detail })))
const id = useId()
</script>

<template>
  <section v-if="rows.length" class="ev">
    <button type="button" class="ev__h" :aria-expanded="open" :aria-controls="open ? id : undefined" @click="open = !open">
      <h2>{{ t('slices.happened') }}</h2><ChevronRight aria-hidden="true" />
      <span v-if="!open" class="m-cut m-quiet">{{ rows[0]!.text }}</span>
      <time v-if="!open" class="m-quiet">{{ ago(rows[0]!.at, now) }}</time>
    </button>
    <ol v-if="open" :id="id">
      <li v-for="(e, i) in rows" :key="i"><span class="m-cut" :title="[e.text, e.detail].filter(Boolean).join('\n')">{{ e.text }}</span><time class="m-quiet">{{ ago(e.at, now) }}</time></li>
    </ol>
  </section>
</template>

<style scoped>
.ev { margin-top: 24px; }
.ev__h { display: grid; grid-template-columns: auto 14px minmax(0, 1fr) auto; column-gap: 8px; align-items: center; width: calc(100% - 24px); min-height: var(--h-ctl); margin: 0 12px; padding: 0 12px; border-radius: var(--radius-sm); text-align: left; }
.ev__h:hover { background: var(--bg-hover); }
.ev__h:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
.ev__h h2 { margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); }
.ev__h svg { width: 14px; height: 14px; stroke-width: 1.75; color: var(--fg-subtle); }
.ev__h[aria-expanded='true'] svg { transform: rotate(90deg); }
.ev__h span { margin-left: 8px; }
.ev ol { margin: 0; padding: 0 24px; list-style: none; }
.ev li { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 16px; min-height: 24px; align-items: center; color: var(--fg-muted); }
</style>
