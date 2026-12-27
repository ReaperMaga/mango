<script setup lang="ts">
import { useSession } from '@/stores/session'

/** Over the page while the server does not answer: what is there stays, and goes on by itself. */
const { t } = useI18n()
const session = useSession()
</script>

<template>
  <div role="status">
    <p v-if="session.down" class="down"><UiStatus tone="busy">{{ t('dashboard.state.down') }}</UiStatus></p>
  </div>
</template>

<style scoped>
.down { display: flex; align-items: center; min-height: var(--h-bar); margin: 0; padding: 4px 24px; border-bottom: 1px solid var(--line-soft); }
.down :deep(.state) { white-space: normal; }
@media (max-width: 720px) { .down { padding: 4px 16px; } }
</style>
