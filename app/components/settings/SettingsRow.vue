<script setup lang="ts">
import { useSettingsMatch } from '~/composables/settingsSearch'

/**
 * A setting on one line, inside a SettingsGroup: what it is on the left (label, optional hint under it), the
 * control on the right. `stacked` puts the control under the text, for controls too wide for a line.
 * `sub` indents it under the row it depends on; `disabled` dims it while that row is off.
 * `keywords` are extra words a settings search finds it by.
 */
const props = defineProps<{ label: string; hint?: string; stacked?: boolean; sub?: boolean; disabled?: boolean; keywords?: string }>()
const id = useId()
const { shown } = useSettingsMatch(() => [props.label, props.hint, props.keywords])
</script>

<template>
  <div v-show="shown" class="srow" :class="{ 'srow--stacked': stacked, 'srow--sub': sub, 'srow--off': disabled }">
    <div class="srow__text">
      <div :id="id" class="srow__label"><slot name="label">{{ label }}</slot></div>
      <p v-if="hint || $slots.hint" class="srow__hint"><slot name="hint">{{ hint }}</slot></p>
    </div>
    <div v-if="$slots.default" class="srow__control">
      <slot :label-id="id" />
    </div>
  </div>
</template>

<style scoped>
.srow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-6);
  min-height: 50px;
  padding: var(--space-2) var(--space-4);
}
.srow__text { flex: 1 1 220px; min-width: 0; }
.srow__label { font-size: var(--text-md); color: var(--fg); line-height: 1.35; overflow-wrap: anywhere; }
.srow__hint {
  margin: 2px 0 0;
  max-width: 58ch;
  font-size: var(--text-xs);
  line-height: 1.45;
  color: var(--fg-subtle);
  text-wrap: pretty;
}
.srow__control { flex: none; display: flex; align-items: center; gap: var(--space-2); max-width: 100%; }
.srow--stacked { flex-direction: column; flex-wrap: nowrap; align-items: stretch; gap: var(--space-3); padding-top: var(--space-3); padding-bottom: var(--space-3); }
.srow--stacked .srow__text { flex: none; }
.srow--sub { padding-left: calc(var(--space-4) + 20px); }
.srow--off .srow__label, .srow--off .srow__hint { color: var(--fg-faint); }
.srow--off .srow__control { opacity: 0.5; pointer-events: none; }
</style>
