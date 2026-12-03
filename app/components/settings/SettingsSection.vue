<script setup lang="ts">
import { ArrowLeft, ChevronRight } from 'lucide-vue-next'
import { OPEN_PAGE, useSettingsScope } from '~/composables/settingsSearch'

/**
 * One settings page: a header (an optional breadcrumb back to the page above, the title, one sentence, and
 * at most one page action at the right), then its groups (SettingsGroup).
 *
 * A sub-page (an agent, a project, a server) passes `crumbs`: the pages above it, outermost first, each
 * with what clicking it does. The first crumb carries the back arrow.
 *
 * In a settings search the page shows only its matching rows, under its title as a link to the page,
 * and hides when nothing on it matched.
 */
const props = defineProps<{
  title: string
  description?: string
  crumbs?: Array<{ label: string; onClick: () => void }>
}>()

const { t } = useI18n()
const id = useId()
const { searching, shown } = useSettingsScope(() => props.title)
/** In a search: going to this page (SettingsView provides it around each page of the results). */
const openPage = inject(OPEN_PAGE, null)
</script>

<template>
  <section v-show="shown" class="spage" :class="{ 'spage--hit': searching }" :aria-labelledby="id">
    <!-- In a search: the page's name, as a way to it -->
    <h2 v-if="searching" :id="id" class="spage__hit">
      <button type="button" class="spage__hit-link" :title="t('settings.search.openPage')" @click="openPage?.()">{{ title }}</button>
    </h2>
    <template v-else>
      <nav v-if="crumbs?.length" class="spage__crumbs" :aria-label="t('settings.crumbs')">
        <template v-for="(c, i) in crumbs" :key="i">
          <ChevronRight v-if="i > 0" class="spage__sep" aria-hidden="true" />
          <button type="button" class="spage__crumb" :title="i === 0 ? t('settings.back') : undefined" @click="c.onClick">
            <ArrowLeft v-if="i === 0" aria-hidden="true" />{{ c.label }}
          </button>
        </template>
      </nav>
      <header class="spage__head">
        <div class="spage__text">
          <h2 :id="id" class="spage__title">
            <slot name="title">{{ title }}</slot>
          </h2>
          <p v-if="description || $slots.description" class="spage__desc">
            <slot name="description">{{ description }}</slot>
          </p>
        </div>
        <div v-if="$slots.actions" class="spage__actions"><slot name="actions" /></div>
      </header>
    </template>
    <slot />
  </section>
</template>

<style scoped>
.spage__crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  margin: calc(var(--space-2) * -1) 0 var(--space-2) calc(var(--space-2) * -1);
  font-size: var(--text-xs);
  color: var(--fg-faint);
}
.spage__crumb {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-xs);
  color: var(--fg-subtle);
}
.spage__crumb:hover { background: var(--bg-hover); color: var(--fg); }
.spage__crumb svg { width: 12px; height: 12px; }
.spage__sep { width: 12px; height: 12px; flex: none; }
.spage__head {
  display: flex;
  align-items: flex-start;
  gap: var(--space-4);
  margin-bottom: var(--space-6);
}
.spage__text { flex: 1; min-width: 0; }
.spage__title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-size: var(--text-xl);
  font-weight: 620;
  letter-spacing: -0.015em;
  line-height: var(--leading-tight);
  overflow-wrap: anywhere;
}
.spage__desc {
  margin: var(--space-1) 0 0;
  max-width: 62ch;
  font-size: var(--text-sm);
  color: var(--fg-subtle);
  text-wrap: pretty;
}
.spage__actions { flex: none; display: flex; align-items: center; gap: var(--space-2); }

/* In a search: pages follow each other, each under its name. */
.spage--hit { margin-bottom: var(--space-8); }
.spage__hit { margin: 0 0 var(--space-3); font-size: var(--text-md); font-weight: 600; }
.spage__hit-link { color: var(--fg); border-radius: var(--radius-xs); }
.spage__hit-link:hover { color: var(--accent-ink); }
</style>
