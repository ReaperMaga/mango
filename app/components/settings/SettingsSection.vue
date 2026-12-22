<script setup lang="ts">
import { OPEN_PAGE, useSettingsScope } from '~/composables/settingsSearch'

/**
 * One settings page: its title (after the pages above it, for a sub-page: `crumbs`, outermost first), one sentence
 * and at most one page action at the right; then its groups (SettingsGroup).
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
    <h2 v-if="searching" :id="id" class="m-h1 spage__found">
      <button type="button" class="spage__hit" :title="t('settings.search.openPage')" @click="openPage?.()">{{ title }}</button>
    </h2>
    <header v-else class="m-page__h">
      <div>
        <h1 :id="id" class="m-h1 spage__title">
          <!-- The pages above it, each a way back, on the title's own line. -->
          <button v-for="(c, i) in crumbs ?? []" :key="i" type="button" class="m-crumb" :title="i === 0 ? t('settings.back') : undefined" @click="c.onClick">{{ c.label }}<span aria-hidden="true"> /</span></button>
          <slot name="title">{{ title }}</slot>
        </h1>
        <p v-if="description || $slots.description"><slot name="description">{{ description }}</slot></p>
      </div>
      <div v-if="$slots.actions" class="m-acts"><slot name="actions" /></div>
    </header>
    <slot />
  </section>
</template>

<style scoped>
.spage__found { padding: 0 24px; margin-bottom: 16px; font-size: var(--text-lg); line-height: var(--lh-lg); }
.spage__hit { color: inherit; font-weight: inherit; }
.spage__hit:hover { color: var(--accent-ink); }
.spage--hit + .spage--hit { margin-top: 40px; }
</style>
