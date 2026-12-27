<script setup lang="ts">
import { useLoreRepo } from '@/composables/useLoreRepo'

/** In place of a view that could not be read: nothing there and where to go instead, or a failure to try again. */
defineProps<{ error: string | null; code: string | null; busy: boolean }>()
defineEmits<{ retry: [] }>()
const { t } = useI18n()
const { to } = useLoreRepo()
</script>

<template>
  <div v-if="code === 'no_file' || code === 'no_revision'" class="m-strip" role="alert">
    <span class="m-grow">{{ code === 'no_file' ? t('dashboard.repos.noFile') : error }}</span>
    <NuxtLink :to="to({})" class="btn btn--secondary btn--md">{{ t('dashboard.repos.toTop') }}</NuxtLink>
  </div>
  <PageState v-else :error="error" :busy="busy" @retry="$emit('retry')" />
</template>
