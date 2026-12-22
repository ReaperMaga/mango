<script setup lang="ts">
import { usePluginRuntime } from '~/plugin-host/runtime'

/** Safe mode, at the top of Settings > Plugins and a plugin's page: plugins did not start this time, and the way to resume them. */
const { t } = useI18n()
const runtime = usePluginRuntime()

const resuming = ref(false)
async function resume() {
  resuming.value = true
  try { await runtime.resume() } finally { resuming.value = false }
}
</script>

<template>
  <div v-if="runtime.safeMode" class="m-strip psafe" role="status">
    <div class="m-grow">
      <span class="is-wait">{{ t('settings.plugins.paused') }}</span>
      <p class="m-second">{{ t('settings.plugins.pausedHint') }}</p>
    </div>
    <UiButton :loading="resuming" @click="resume">{{ t('settings.plugins.resume') }}</UiButton>
  </div>
</template>

<style scoped>
.psafe { margin-bottom: 24px; }
.psafe p { margin: 0; text-wrap: pretty; }
</style>
