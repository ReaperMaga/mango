<script setup lang="ts">
import { useSession } from '@/stores/session'

/** Before the server answered for the first time: nothing for a moment, then that it does not. */
const { t } = useI18n()
const session = useSession()
const host = location.host
</script>

<template>
  <div class="boot">
    <main v-if="session.down || session.stuck" class="boot__in" role="status">
      <UiMangoMark :size="28" />
      <h1 class="m-h1">{{ t('dashboard.state.bootTitle') }}</h1>
      <p>{{ t('dashboard.state.bootText', { host }) }}</p>
    </main>
  </div>
</template>

<style scoped>
.boot { display: grid; place-items: center; min-height: 100dvh; padding: 24px; background: var(--paint-app); }
.boot__in { max-width: 400px; }
.boot h1 { margin: 16px 0 4px; }
.boot p { margin: 0; color: var(--fg-muted); text-wrap: pretty; }
</style>
