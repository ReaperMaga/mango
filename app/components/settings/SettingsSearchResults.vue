<script setup lang="ts">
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
    <p v-if="!shown" class="sresults__none" role="status">{{ t('settings.search.none', { query }) }}</p>
  </div>
</template>

<style scoped>
.sresults__none { margin: 0; padding: 0 24px; color: var(--fg-muted); overflow-wrap: anywhere; }
</style>
