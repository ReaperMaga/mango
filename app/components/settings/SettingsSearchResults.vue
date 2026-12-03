<script setup lang="ts">
import { SearchX } from 'lucide-vue-next'
import { useSettingsScope } from '~/composables/settingsSearch'

/**
 * The results of a settings search: the pages in the default slot hide what didn't match; this says so
 * when nothing anywhere did.
 */
defineProps<{ query: string }>()
const { t } = useI18n()
const { shown } = useSettingsScope(() => undefined)
</script>

<template>
  <div class="sresults">
    <slot />
    <div v-if="!shown" class="sresults__none" role="status">
      <SearchX aria-hidden="true" />
      <p>{{ t('settings.search.none', { query }) }}</p>
    </div>
  </div>
</template>

<style scoped>
.sresults__none {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-12) 0;
  font-size: var(--text-sm);
  color: var(--fg-subtle);
  text-align: center;
}
.sresults__none svg { width: 20px; height: 20px; color: var(--fg-faint); }
.sresults__none p { margin: 0; max-width: 40ch; }
</style>
