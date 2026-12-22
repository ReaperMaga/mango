<script setup lang="ts">
import { useSettingsMatch } from '~/composables/settingsSearch'

/** One thing known about an environment or a server: its name, what it is, and at the end what changes it. */
const props = defineProps<{ label: string; value?: string | null; mono?: boolean }>()
const { shown } = useSettingsMatch(() => [props.label, props.value])
</script>

<template>
  <div v-show="shown">
    <div class="m-it is-flat">
      <span class="m-cut"><slot name="label">{{ label }}</slot></span>
      <span class="m-it__d m-cut" :title="value ?? undefined"><slot><span class="selectable" :class="{ 'm-mono': mono }">{{ value }}</span></slot></span>
      <span v-if="$slots.end" class="m-it__e"><slot name="end" /></span>
    </div>
    <slot name="below" />
  </div>
</template>
