<script setup lang="ts">
import { useSession } from '@/stores/session'

/**
 * In place of what a page would show: still reading (said only when it takes a moment), or why it could not. While the
 * server is away there is nothing to press: the page reads again once it is back (`useRead`).
 */
defineProps<{ error: string | null; busy?: boolean }>()
defineEmits<{ retry: [] }>()
const { t } = useI18n()
const session = useSession()
const slow = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
onMounted(() => { timer = setTimeout(() => { slow.value = true }, 400) })
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div v-if="error && !session.down" class="m-strip" role="alert">
    <span class="m-grow">{{ t('dashboard.state.loadFailed') }}<span class="m-quiet ps__why">{{ error }}</span></span>
    <UiButton :loading="busy" @click="$emit('retry')">{{ t('common.actions.retry') }}</UiButton>
  </div>
  <p v-else-if="session.down" class="ps__wait" role="status">{{ t('dashboard.state.loadsLater') }}</p>
  <p v-else class="ps__wait" role="status">{{ slow ? t('dashboard.state.loading') : '' }}</p>
</template>

<style scoped>
.ps__why { display: block; overflow-wrap: anywhere; }
.ps__wait { min-height: var(--lh-sm); margin: 0; padding: 0 24px; color: var(--fg-subtle); }
@media (max-width: 720px) { .ps__wait { padding: 0 16px; } }
</style>
