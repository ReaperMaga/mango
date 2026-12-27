<script setup lang="ts">
import { useSession } from '@/stores/session'

/** Before anyone is signed in, and for the one question a device asks: the same sheet, with a single narrow column. */
const { t } = useI18n()
const session = useSession()
</script>

<template>
  <div class="pl">
    <div class="pl__sheet m-sheet">
      <DownBar />
      <main id="page" class="pl__page" tabindex="-1">
        <div class="pl__col">
          <p class="pl__id"><UiMangoMark :size="24" aria-hidden="true" /><span class="m-cut"><span class="m-name">{{ t('dashboard.title') }}</span> <span class="m-quiet">{{ session.host }}</span></span></p>
          <slot />
        </div>
      </main>
    </div>
  </div>
</template>

<style scoped>
.pl { display: flex; height: 100dvh; padding: 8px; background: var(--paint-app); }
.pl__page { flex: 1; min-height: 0; overflow-y: auto; }
.pl__col { width: min(360px, calc(100% - 32px)); margin: 0 auto; padding: min(14vh, 120px) 0 48px; }
.pl__id { display: flex; align-items: center; gap: 8px; margin: 0 0 24px; }
@media (max-width: 720px) {
  .pl { padding: env(safe-area-inset-top) 0 0; }
  .pl__sheet { border-width: 0; border-radius: 0; }
  .pl__col { padding: 24px 0 calc(32px + env(safe-area-inset-bottom)); }
}
</style>
