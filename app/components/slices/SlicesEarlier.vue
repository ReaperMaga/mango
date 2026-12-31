<script setup lang="ts">
import type { SliceRun } from '~/types/slices'

/** The foot of an earlier run: nothing is written to it, so one line says what it is, with the way back. */
const props = defineProps<{ run: SliceRun }>()
const emit = defineEmits<{ back: [] }>()
const { t } = useI18n()
const { page } = useSliceActs(() => props.run)
</script>

<template>
  <div class="m-strip ea">
    <div class="m-grow">
      <p>{{ t('orchestrator.history.viewing') }}</p>
      <p v-if="page.error" class="m-small is-fail" role="alert">{{ page.error }}</p>
    </div>
    <UiButton size="sm" @click="emit('back')">{{ t('orchestrator.history.back') }}</UiButton>
  </div>
</template>

<style scoped>
.ea p { margin: 0; overflow-wrap: anywhere; }
</style>
