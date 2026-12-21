<script setup lang="ts">
import {
  ChevronsDownUp, ChevronsUpDown, ChevronDown, ChevronUp, Crosshair, ListTree, LocateFixed, Maximize, Network, OctagonAlert, Scan, Search, X, ZoomIn, ZoomOut,
} from 'lucide-vue-next'
import type { GraphViewport } from '~/types/runGraph'

/*
 * The Graph view's toolbar: viewing controls only (zoom, fit, search, highlighting, focus, follow, phases, outline).
 * Nothing here approves, retries, schedules or edits: it emits what the person asked to see, and the canvas
 * turns that into a new viewport.
 */

const props = defineProps<{
  viewport: GraphViewport
  zoom: number
  canZoomIn: boolean
  canZoomOut: boolean
  /** Search matches, and which one is current (0-based, -1 for none). */
  hits: number
  hitIndex: number
  active: number
  blocked: number
  /** Whether the live state has a critical path to show. */
  critical: boolean
  phases: number
  allExpanded: boolean
  outline: boolean
}>()

const emit = defineEmits<{
  zoomIn: []
  zoomOut: []
  fit: []
  reset: []
  query: [string]
  hit: [1 | -1]
  highlight: [GraphViewport['highlight']]
  focus: ['active' | 'blocked']
  follow: [boolean]
  phases: [boolean]
  outline: [boolean]
}>()

const { t } = useI18n()
const search = ref<HTMLInputElement>()
defineExpose({ focusSearch: () => { search.value?.focus(); search.value?.select() } })

const highlights = computed(() => [
  { value: 'none', label: t('graphUI.highlightNone') },
  { value: 'ancestors', label: t('graphUI.ancestors'), disabled: !props.viewport.selectedNodeId },
  { value: 'descendants', label: t('graphUI.descendants'), disabled: !props.viewport.selectedNodeId },
  { value: 'critical-path', label: t('graphUI.criticalPath'), disabled: !props.critical },
] as const)
const menuItems = computed(() => highlights.value.map(h => ({
  label: h.label, disabled: 'disabled' in h && h.disabled, check: 'radio' as const,
  checked: props.viewport.highlight === h.value, onSelect: () => emit('highlight', h.value),
})))

function onSearchKey(e: KeyboardEvent) {
  if (e.key === 'Enter') { e.preventDefault(); emit('hit', e.shiftKey ? -1 : 1) }
  else if (e.key === 'Escape' && props.viewport.query) { e.preventDefault(); e.stopPropagation(); emit('query', '') }
}
</script>

<template>
  <div class="graph-toolbar" role="group" :aria-label="t('graphUI.toolbar')">
    <div class="graph-toolbar__group">
      <UiIconButton size="sm" :label="t('graphUI.zoomOut')" shortcut="-" :disabled="!canZoomOut" @click="emit('zoomOut')"><ZoomOut /></UiIconButton>
      <output class="graph-toolbar__zoom" :aria-label="t('graphUI.zoomLevel', { n: zoom })">{{ zoom }}%</output>
      <UiIconButton size="sm" :label="t('graphUI.zoomIn')" shortcut="+" :disabled="!canZoomIn" @click="emit('zoomIn')"><ZoomIn /></UiIconButton>
      <UiIconButton size="sm" :label="t('graphUI.fit')" shortcut="0" @click="emit('fit')"><Maximize /></UiIconButton>
      <UiIconButton size="sm" :label="t('graphUI.reset')" @click="emit('reset')"><Scan /></UiIconButton>
    </div>

    <div class="graph-toolbar__search" role="search">
      <Search class="graph-toolbar__search-icon" aria-hidden="true" />
      <input
        ref="search"
        class="input-compact"
        type="search"
        :value="viewport.query"
        :placeholder="t('graphUI.search')"
        :aria-label="t('graphUI.search')"
        aria-keyshortcuts="/"
        spellcheck="false"
        @input="emit('query', ($event.target as HTMLInputElement).value)"
        @keydown="onSearchKey"
      >
      <template v-if="viewport.query">
        <span class="graph-toolbar__count" role="status">
          {{ hits && hitIndex >= 0 ? t('graphUI.searchHits', { n: hitIndex + 1, total: hits }) : hits || t('graphUI.noHits') }}
        </span>
        <UiIconButton size="sm" :label="t('graphUI.prevHit')" :disabled="!hits" @click="emit('hit', -1)"><ChevronUp /></UiIconButton>
        <UiIconButton size="sm" :label="t('graphUI.nextHit')" :disabled="!hits" @click="emit('hit', 1)"><ChevronDown /></UiIconButton>
        <UiIconButton size="sm" :label="t('graphUI.clearSearch')" @click="emit('query', '')"><X /></UiIconButton>
      </template>
    </div>

    <div class="graph-toolbar__group">
      <UiMenu :items="menuItems" :label="t('graphUI.highlight')" :max-width="320">
        <template #default="{ toggle }">
          <UiIconButton size="sm" :active="viewport.highlight !== 'none'"
            :label="t('graphUI.highlight') + ' · ' + highlights.find(h => h.value === viewport.highlight)?.label" @click="toggle"><Network /></UiIconButton>
        </template>
      </UiMenu>
      <UiButton size="sm" variant="ghost" :disabled="!active" :title="t('graphUI.focusActive')" :aria-label="t('graphUI.activeCount', { n: active })" @click="emit('focus', 'active')">
        <Crosshair /> {{ active }}
      </UiButton>
      <UiButton size="sm" variant="ghost" :disabled="!blocked" :title="t('graphUI.focusBlocked')" :aria-label="t('graphUI.blockedCount', { n: blocked })" @click="emit('focus', 'blocked')">
        <OctagonAlert /> {{ blocked }}
      </UiButton>
      <UiIconButton size="sm" :active="viewport.follow" :aria-pressed="viewport.follow" :label="t('graphUI.follow')" @click="emit('follow', !viewport.follow)">
        <LocateFixed />
      </UiIconButton>
      <UiIconButton v-if="phases" size="sm" :label="allExpanded ? t('graphUI.collapseAll') : t('graphUI.expandAll')" @click="emit('phases', !allExpanded)">
        <ChevronsDownUp v-if="allExpanded" /><ChevronsUpDown v-else />
      </UiIconButton>
      <UiIconButton size="sm" :active="outline" :aria-pressed="outline" :label="t('graphUI.outline')" @click="emit('outline', !outline)">
        <ListTree />
      </UiIconButton>
    </div>
  </div>
</template>

<style scoped>
.graph-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  padding: var(--space-1) var(--space-2);
  border-bottom: 1px solid var(--line-soft);
  background: var(--bg-canvas);
}
.graph-toolbar__group { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); }
.graph-toolbar__zoom {
  min-width: 4ch;
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  text-align: center;
  color: var(--fg-muted);
}
.graph-toolbar__search { position: relative; display: flex; align-items: center; gap: var(--space-1); flex: 1 1 130px; min-width: 0; }
.graph-toolbar__search input { flex: 1; min-width: 0; height: 26px; padding-inline-start: 24px; border-radius: var(--radius-sm); border: 1px solid var(--field-line); }
.graph-toolbar__search-icon { position: absolute; left: 7px; width: 13px; height: 13px; color: var(--fg-subtle); pointer-events: none; }
.graph-toolbar__count { font-size: var(--text-xs); color: var(--fg-muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.graph-toolbar__search:has(.graph-toolbar__count) { flex-basis: min(100%, 300px); }
.graph-toolbar__count { min-width: 0; text-overflow: ellipsis; overflow: hidden; max-width: 40%; }
.graph-toolbar :deep(.btn) { gap: var(--space-1); padding-inline: var(--space-1); }
.graph-toolbar :deep(button:focus-visible) { outline: 2px solid var(--focus-ring); }
.graph-toolbar :deep(.btn svg) { width: 14px; height: 14px; }
</style>
