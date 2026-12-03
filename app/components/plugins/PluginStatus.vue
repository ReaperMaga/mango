<script setup lang="ts">
import type { PluginRunStatus } from '~/plugin-host/types'
import SettingsStatus from '~/components/settings/SettingsStatus.vue'

/** A plugin's run state as a Settings status: a dot and a word, in the tone of the state. */
const props = defineProps<{ status: PluginRunStatus | null | undefined }>()

const { t } = useI18n()
const TONE: Record<PluginRunStatus, 'good' | 'warn' | 'bad' | 'busy' | 'idle'> = {
  active: 'good',
  loading: 'busy',
  error: 'bad',
  incompatible: 'warn',
  builtIn: 'idle',
  paused: 'idle',
  disabled: 'idle',
}
const tone = computed(() => TONE[props.status ?? 'disabled'])
const word = computed(() => t(`plugins.status.${props.status ?? 'disabled'}`))
</script>

<template>
  <SettingsStatus :tone="tone">{{ word }}</SettingsStatus>
</template>
