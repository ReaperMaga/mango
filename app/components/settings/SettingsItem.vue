<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { useSettingsMatch } from '~/composables/settingsSearch'

/**
 * One thing in a settings list (an agent, a project, a server, a plugin), inside a SettingsGroup:
 * an optional icon tile, the name with a faint line of details under it, and its status and actions at the
 * right. With `to`, the row opens the thing's own page (emits `open`, shows a chevron); controls inside the
 * row keep their own clicks.
 *
 * Slots: `icon` (the tile's content), `name` (instead of the `name` prop, e.g. with a version beside it),
 * `meta` (instead of `meta`), default (the right side: a SettingsStatus, buttons, a switch), `below` (a
 * panel under the row: a terminal, a form, a confirmation).
 */
const props = defineProps<{
  name?: string
  /** Faint details under the name, shown with gaps between them. */
  meta?: Array<string | null | undefined | false>
  to?: boolean
  /** Dimmed: turned off. */
  dim?: boolean
  /** Monospace meta (paths, commands). */
  metaMono?: boolean
  keywords?: string
}>()
const emit = defineEmits<{ open: [] }>()

const { t } = useI18n()
const metaList = computed(() => (props.meta ?? []).filter((m): m is string => !!m))
const { shown } = useSettingsMatch(() => [props.name, ...metaList.value, props.keywords])

/** A click on the row opens it, but not one on a control inside it. */
function onClick(e: MouseEvent) {
  if (!props.to) return
  const target = e.target as HTMLElement
  if (target.closest('button, a, input, select, textarea, label, [role="switch"], [role="menu"], .sitem__below')) return
  emit('open')
}
</script>

<template>
  <div v-show="shown" class="sitem" :class="{ 'sitem--to': to, 'sitem--dim': dim }" @click="onClick">
    <div class="sitem__main">
      <span v-if="$slots.icon" class="sitem__icon" aria-hidden="true"><slot name="icon" /></span>
      <div class="sitem__text">
        <div class="sitem__name">
          <button v-if="to" type="button" class="sitem__open" :title="t('settings.openItem', { name: name ?? '' })" @click.stop="emit('open')">
            <slot name="name">{{ name }}</slot>
          </button>
          <slot v-else name="name">{{ name }}</slot>
        </div>
        <div v-if="metaList.length || $slots.meta" class="sitem__meta" :class="{ 'sitem__meta--mono': metaMono }">
          <slot name="meta"><span v-for="(m, i) in metaList" :key="i">{{ m }}</span></slot>
        </div>
      </div>
      <div v-if="$slots.default || to" class="sitem__end">
        <slot />
        <ChevronRight v-if="to" class="sitem__chev" aria-hidden="true" />
      </div>
    </div>
    <div v-if="$slots.below" class="sitem__below"><slot name="below" /></div>
  </div>
</template>

<style scoped>
.sitem:first-child { border-top-left-radius: inherit; border-top-right-radius: inherit; }
.sitem:last-child { border-bottom-left-radius: inherit; border-bottom-right-radius: inherit; }
.sitem__main {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 54px;
  padding: var(--space-2) var(--space-3) var(--space-2) var(--space-4);
}
.sitem--to { cursor: pointer; }
.sitem--to:hover { background: var(--bg-hover); }
.sitem--dim .sitem__text, .sitem--dim .sitem__icon { opacity: 0.55; }
.sitem__icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  color: var(--fg-muted);
}
:root[data-theme='light'] .sitem__icon { background: var(--bg-panel); box-shadow: inset 0 0 0 1px var(--line); }
.sitem__icon :deep(svg) { width: 15px; height: 15px; stroke-width: 1.75; }
.sitem__text { flex: 1; min-width: 0; }
.sitem__name {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--space-2);
  font-size: var(--text-md);
  font-weight: 500;
  color: var(--fg);
  overflow-wrap: anywhere;
}
.sitem__open { font: inherit; color: inherit; text-align: left; border-radius: var(--radius-xs); }
.sitem__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-3);
  margin-top: 1px;
  font-size: var(--text-xs);
  color: var(--fg-faint);
  overflow-wrap: anywhere;
}
.sitem__meta--mono { font-family: var(--font-mono); font-size: 11px; }
.sitem__end { flex: none; display: flex; align-items: center; gap: var(--space-2); }
.sitem__chev { width: 14px; height: 14px; color: var(--fg-faint); }
.sitem__below { padding: 0 var(--space-4) var(--space-3); cursor: auto; }
</style>
