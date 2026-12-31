<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import { isLoud, isReworking, rowsOf, stageOf, underOf, workOf } from '~/slices/view'
import { LAST, PLAN } from '~/slices/contract'
import { plain } from '~/slices/words'
import { useThreads } from '~/stores/threads'

/**
 * What is built, as a list: a line under the slices that have something to say, and at its end what goes on that belongs to
 * none of them. A click opens a slice beside the page, a second one closes it.
 */
const props = defineProps<{ run: SliceRun; asking: string[]; now: number }>()
const threads = useThreads()
const { t, row, under, work } = useSliceWords(() => props.run.projectPath)
const { open, close, openSlice } = useSliceActs(() => props.run)
/** Says something else than when the person last read the plan, or is proven by something else. */
const isNew = (id: string) => {
  const changed = stageOf(props.run) === 'plan' ? props.run.plan?.changed : undefined
  return !!changed && (changed.slices.includes(id) || !!props.run.slices.find(s => s.id === id)?.checks.some(c => changed.checks.includes(c)))
}
const rows = computed(() => rowsOf(props.run, props.asking).map((r) => {
  const below = underOf(props.run, r)
  const says = below && under(below, props.now)
  return { ...r, says, waits: below?.code === 'waits', loud: isLoud(props.run, r), fresh: isNew(r.id), heard: plain(says ?? row(r, props.now)) }
}))
const other = computed(() => {
  const w = workOf(props.run)
  const chat = threads.byId(props.run.chats[w?.code === 'last' ? LAST : PLAN] ?? '')
  return w && { ...work(w, props.now), chat: w.code === 'trying' ? undefined : chat }
})
const old = computed(() => isReworking(props.run))
const root = ref<HTMLElement>()
/** Brings a slice's row into view, when it is not. */
const show = (id: string) => root.value?.children[rows.value.findIndex(r => r.id === id)]?.scrollIntoView({ block: 'nearest' })
watch(openSlice, id => { if (id) void nextTick(() => show(id)) })
defineExpose({ show })
</script>

<template>
  <ul ref="root" class="li">
    <li v-for="r in rows" :key="r.id">
      <button type="button" class="li__r" :class="{ 'is-loud': r.loud, 'is-on': openSlice === r.id, 'is-old': old }" :aria-label="[r.title, r.fresh ? t('slices.isNew') : '', r.heard].filter(Boolean).join(', ')" :aria-expanded="openSlice === r.id" @click="openSlice === r.id ? close() : open(r.id)">
        <UiRipenessDot :status="r.dot" aria-hidden="true" />
        <span class="li__t">{{ r.title }}<span v-if="r.fresh" class="li__new m-small">{{ t('slices.isNew') }}</span></span>
        <span v-if="r.says" class="li__s tabular" :class="{ 'is-wait': r.waits }"><SlicesText :said="r.says" /></span>
      </button>
    </li>
    <li v-if="other">
      <component :is="other.chat ? 'button' : 'div'" :type="other.chat ? 'button' : undefined" class="li__r is-loud" :title="other.chat ? t('slices.planning.open') : undefined" @click="other.chat && threads.show(other.chat.id)">
        <UiRipenessDot status="running" aria-hidden="true" />
        <span class="li__t">{{ other.title }}</span>
        <span v-if="other.said.length" class="li__s tabular"><SlicesText :said="other.said" /></span>
      </component>
    </li>
  </ul>
</template>

<style scoped>
.li { margin: 24px 0 0; padding: 0; list-style: none; }
.li__r { display: grid; grid-template-columns: 16px minmax(0, 1fr); column-gap: 8px; width: calc(100% - 24px); margin: 0 12px; padding: 9px 12px; border-radius: var(--radius-sm); font-size: var(--text-lg); line-height: var(--lh-lg); color: var(--fg-muted); text-align: left; }
button.li__r:hover { background: var(--bg-hover); }
button.li__r:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
.li__r > .ripe { margin-top: 3px; pointer-events: none; }
.li__t { overflow-wrap: anywhere; text-wrap: pretty; }
.li__s { grid-column: 2; overflow-wrap: anywhere; text-wrap: pretty; font-size: var(--text-sm); line-height: var(--lh-sm); }
.li__s:not(.is-wait) { color: var(--fg-muted); }
.li__s :deep(code) { font-size: var(--text-code); }
.li__new { margin-left: 8px; color: var(--accent-ink); }
.li__r:is(.is-loud, .is-on) { color: var(--fg); }
.li__r.is-on, button.li__r.is-on:hover { background: var(--bg-active); }
/* The plan is being changed: it is still read, but no longer what counts. */
.li__r.is-old, .li__r.is-old .li__s { color: var(--fg-subtle); }
.li__r.is-old > .ripe { opacity: 0.6; }
</style>
