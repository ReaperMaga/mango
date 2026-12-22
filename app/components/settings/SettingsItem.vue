<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { useSettingsMatch } from '~/composables/settingsSearch'

/**
 * One thing in a settings list (an agent, a project, a server, a plugin), inside a SettingsGroup:
 * an optional icon on the page's edge, the name with a quiet line of details under it, and its status and actions at
 * the right. With `to`, the row opens the thing's own page (emits `open`, shows a chevron); controls inside the
 * row keep their own clicks.
 *
 * Slots: `icon`, `name` (instead of the `name` prop, e.g. with a version beside it),
 * `meta` (instead of `meta`), default (the right side: a UiStatus, buttons, a switch), `below` (a
 * panel under the row: a terminal, a form, a confirmation).
 */
const props = defineProps<{
  name?: string
  /** Quiet details under the name, a dot between them. */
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
  <div v-show="shown" class="sitem" :class="{ 'is-dim': dim }">
    <div class="m-set" :class="{ 'is-go': to }" @click="onClick">
      <span v-if="$slots.icon" class="m-set__i" aria-hidden="true"><slot name="icon" /></span>
      <div class="sitem__m">
        <div class="sitem__name">
          <button v-if="to" type="button" class="sitem__open" :title="t('settings.openItem', { name: name ?? '' })" @click.stop="emit('open')">
            <slot name="name">{{ name }}</slot>
          </button>
          <slot v-else name="name">{{ name }}</slot>
        </div>
        <div v-if="metaList.length || $slots.meta" class="m-set__s" :class="{ 'm-mono sitem__mono': metaMono }">
          <slot name="meta">{{ metaList.join(' · ') }}</slot>
        </div>
      </div>
      <div v-if="$slots.default || to" class="m-set__c">
        <slot />
        <ChevronRight v-if="to" class="sitem__chev" aria-hidden="true" />
      </div>
    </div>
    <div v-if="$slots.below" class="sitem__below" :class="{ 'has-icon': $slots.icon }"><slot name="below" /></div>
  </div>
</template>

<style scoped>
.sitem__m { min-width: 0; }
.sitem__name { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; overflow-wrap: anywhere; }
.sitem__open { font: inherit; color: inherit; text-align: left; }
.sitem__mono { font-size: var(--text-xs); }
.sitem__chev { width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.is-dim .sitem__m, .is-dim .m-set__i { opacity: 0.55; }
.sitem__below { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0 24px 16px; }
.sitem__below.has-icon { padding-left: 48px; }
</style>
