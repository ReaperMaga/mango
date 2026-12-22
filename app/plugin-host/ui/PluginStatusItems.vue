<script setup lang="ts">
import PluginIcon from './PluginIcon.vue'
import { read, reg, report, shown } from '~/plugin-host/registry'
import type { Owned } from '~/plugin-host/registry'
import type { PluginIcon as Icon, PluginStatusItem } from '~/plugin-host/types'

/**
 * Plugins' status items (`ui.statusItems`) in one place: after the project in the titlebar, its right
 * side, or a row in the sidebar foot. Quiet chrome like the titlebar's own widgets: subtle ink, the Hover Wash when one
 * can be clicked. Nothing renders while no plugin has one there.
 */
const { t } = useI18n()
const props = defineProps<{ location: PluginStatusItem['location'] }>()

interface Row { key: string; text: string; icon: Icon | undefined; tooltip: string; item: Owned<PluginStatusItem> }

const rows = computed<Row[]>(() => reg.statusItems
  .filter(i => i.location === props.location && shown(i))
  .map(i => ({
    key: i.fullId,
    text: String(read(i.text, i.pluginId, '', 'status text') ?? ''),
    icon: read(i.icon, i.pluginId, undefined, 'status icon'),
    tooltip: String(read(i.tooltip, i.pluginId, '', 'status tooltip') ?? ''),
    item: i,
  }))
  .filter(r => r.text || r.icon))

function click(r: Row) {
  try { r.item.onClick?.() } catch (e) { report(r.item.pluginId, e, `status item ${r.item.id}`) }
}
</script>

<template>
  <div v-if="rows.length" class="psi" :class="`psi--${location}`" role="group" :aria-label="t('plugins.view.statusItems')">
    <component
      :is="r.item.onClick ? 'button' : 'span'"
      v-for="r in rows"
      :key="r.key"
      :type="r.item.onClick ? 'button' : undefined"
      class="psi__item"
      :class="{ 'is-button': !!r.item.onClick }"
      :title="r.tooltip || undefined"
      :aria-label="location === 'project' || !r.text ? r.text || r.tooltip || undefined : undefined"
      @click="r.item.onClick && click(r)"
    >
      <PluginIcon v-if="r.icon" :icon="r.icon" class="psi__icon" />
      <span v-if="r.text" class="psi__text tabular">{{ r.text }}</span>
    </component>
  </div>
</template>

<style scoped>
.psi { display: flex; align-items: center; gap: 2px; min-width: 0; }
.psi--sidebar { flex-wrap: wrap; }
.psi__item { display: inline-flex; align-items: center; gap: 8px; height: var(--h-row); min-width: 0; max-width: 220px; padding: 0 8px; border-radius: var(--radius-sm); color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); }
.psi__item.is-button:hover { background: var(--bg-hover); color: var(--fg); }
.psi__icon { flex: none; width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.psi__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* In a small window the icon stays; the words are its tooltip. */
@media (max-width: 1100px) { .psi:not(.psi--sidebar) .psi__icon ~ .psi__text { display: none; } }
</style>
