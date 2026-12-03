<script setup lang="ts">
import { usePluginRuntime } from '~/plugin-host/runtime'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'
import SettingsStatus from '~/components/settings/SettingsStatus.vue'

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
  <SettingsGroup v-if="runtime.safeMode" class="psafe">
    <SettingsRow :label="t('settings.plugins.paused')" :hint="t('settings.plugins.pausedHint')" role="status">
      <template #label><SettingsStatus tone="warn" class="psafe__word">{{ t('settings.plugins.paused') }}</SettingsStatus></template>
      <UiButton size="sm" :loading="resuming" @click="resume">{{ t('settings.plugins.resume') }}</UiButton>
    </SettingsRow>
  </SettingsGroup>
</template>

<style scoped>
.psafe { margin-bottom: var(--space-6); }
.psafe__word { font-size: var(--text-md); }
</style>
