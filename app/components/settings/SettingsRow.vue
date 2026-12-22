<script setup lang="ts">
import { useSettingsMatch } from '~/composables/settingsSearch'

/**
 * A setting on one line, inside a SettingsGroup: what it is on the left (label, optional hint under it), the
 * control on the right. `stacked` puts the control under the text, for controls too wide for a line.
 * `aside` is a quiet word at the end of the first line (the name of what is chosen below).
 * `sub` indents it under the row it depends on; `disabled` dims it while that row is off.
 * `keywords` are extra words a settings search finds it by.
 */
const props = defineProps<{ label: string; hint?: string; aside?: string; stacked?: boolean; sub?: boolean; disabled?: boolean; keywords?: string }>()
const id = useId()
const { shown } = useSettingsMatch(() => [props.label, props.hint, props.keywords])
</script>

<template>
  <div v-show="shown" class="m-set srow" :class="{ 'is-stacked': stacked, 'is-off': disabled, 'srow--sub': sub }">
    <div>
      <span v-if="aside" class="srow__aside">{{ aside }}</span>
      <span :id="id"><slot name="label">{{ label }}</slot></span>
      <p v-if="hint || $slots.hint" class="m-set__s"><slot name="hint">{{ hint }}</slot></p>
    </div>
    <div v-if="$slots.default" class="m-set__c">
      <slot :label-id="id" />
    </div>
  </div>
</template>

<style scoped>
.srow__aside { float: right; color: var(--fg-muted); }
/* A row that depends on the one above it. */
.srow--sub { padding-left: 48px; }
.srow--sub::before { left: 48px; }
</style>
