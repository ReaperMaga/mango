<script setup lang="ts">
import type { PluginSettingField } from '~/types/ipc'
import { usePlugins } from '~/stores/plugins'
import SettingsRow from '~/components/settings/SettingsRow.vue'

/**
 * A plugin's declarative settings (`settings` in its manifest) as Settings rows, for a SettingsGroup: a
 * switch, a field, a text area, a number or a choice. Values save as they change (stores/plugins.ts); the
 * plugin reads them through `mango.settings` and hears about changes. Reset is the group's (PluginDetail).
 */
const props = defineProps<{ pluginId: string; fields: PluginSettingField[] }>()
const { t } = useI18n()
const plugins = usePlugins()

const value = (f: PluginSettingField) => plugins.setting(props.pluginId, f.key)
const set = (f: PluginSettingField, v: unknown) => plugins.setSetting(props.pluginId, f.key, v)

const str = (f: PluginSettingField) => {
  const v = value(f)
  return v === undefined || v === null ? '' : String(v)
}
const bool = (f: PluginSettingField) => !!value(f)

/** Numbers commit on change (Enter, leaving the field), kept within min and max; empty goes back to the default. */
function setNumber(f: PluginSettingField, e: Event) {
  const el = e.target as HTMLInputElement
  if (el.value.trim() === '') {
    plugins.clearSetting(props.pluginId, f.key)
    el.value = str(f)
    return
  }
  let n = Number(el.value)
  if (!Number.isFinite(n)) {
    el.value = str(f)
    return
  }
  if (typeof f.min === 'number') n = Math.max(f.min, n)
  if (typeof f.max === 'number') n = Math.min(f.max, n)
  el.value = String(n)
  set(f, n)
}

const options = (f: PluginSettingField) => (f.options ?? []).map(o => ({ value: String(o.value), label: o.label }))
const selected = (f: PluginSettingField) => {
  const v = str(f)
  return options(f).some(o => o.value === v) ? v : (options(f)[0]?.value ?? '')
}

const rangeHint = (f: PluginSettingField) =>
  typeof f.min === 'number' && typeof f.max === 'number' ? t('plugins.form.range', { min: f.min, max: f.max })
    : typeof f.min === 'number' ? t('plugins.form.atLeast', { min: f.min })
      : typeof f.max === 'number' ? t('plugins.form.atMost', { max: f.max }) : ''
const hintOf = (f: PluginSettingField) => [f.description?.replace(/\.\s*$/, ''), f.type === 'number' ? rangeHint(f) : ''].filter(Boolean).join('. ')
</script>

<template>
  <template v-for="f in fields" :key="f.key">
    <SettingsRow v-if="f.type === 'boolean'" :label="f.label" :hint="f.description">
      <template #default="{ labelId }">
        <UiSwitch :model-value="bool(f)" :labelledby="labelId" @update:model-value="v => set(f, v)" />
      </template>
    </SettingsRow>

    <SettingsRow v-else-if="f.type === 'select'" :label="f.label" :hint="f.description">
      <template #default="{ labelId }">
        <UiSelect :model-value="selected(f)" :options="options(f)" :labelledby="labelId" :label="f.label" @update:model-value="v => set(f, v)" />
      </template>
    </SettingsRow>

    <SettingsRow v-else-if="f.type === 'number'" :label="f.label" :hint="hintOf(f)">
      <template #default="{ labelId }">
        <UiInput
          class="psf__n tabular"
          type="number"
          :model-value="str(f)"
          :min="f.min"
          :max="f.max"
          :placeholder="f.placeholder"
          :aria-labelledby="labelId"
          @change="setNumber(f, $event)"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
      </template>
    </SettingsRow>

    <SettingsRow v-else-if="f.type === 'text'" :label="f.label" :hint="f.description" stacked>
      <template #default="{ labelId }">
        <UiTextarea :model-value="str(f)" :rows="4" :placeholder="f.placeholder" :aria-labelledby="labelId" spellcheck="false" @update:model-value="v => set(f, String(v))" />
      </template>
    </SettingsRow>

    <SettingsRow v-else :label="f.label" :hint="f.description">
      <template #default="{ labelId }">
        <UiInput :model-value="str(f)" :placeholder="f.placeholder" :aria-labelledby="labelId" spellcheck="false" autocomplete="off" @update:model-value="v => set(f, String(v))" />
      </template>
    </SettingsRow>
  </template>
</template>

<style scoped>
.m-set__c > .psf__n.m-box { width: 112px; }
</style>
