<script setup lang="ts">
import { workbenchOf } from '~/utils/workbench'
import { useWorkspace, type ColorScheme, type SchemeId, type Corners, type IslandGap, type Layout, type MonoFont, type Motion, type TextSize, type Theme, type UiFont } from '~/stores/workspace'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSegmented from './SettingsSegmented.vue'
import SettingsSchemePicker from './SettingsSchemePicker.vue'
import SettingsSelect from './SettingsSelect.vue'
import SettingsLayoutPicker from './SettingsLayoutPicker.vue'
import { effectiveScheme } from '~/plugin-host/ids'
import { isPluginSchemeRegistered, pluginNames, reg } from '~/plugin-host/registry'

const { t } = useI18n()
const ws = useWorkspace()
/** Space between islands only means something with islands: classic hides it. */
const islands = computed(() => ws.layout === 'islands')

const islandGaps = computed<Array<{ value: IslandGap; label: string }>>(() => [
  { value: 'tight', label: t('appearance.islandGap.tight') },
  { value: 'regular', label: t('appearance.islandGap.regular') },
  { value: 'roomy', label: t('appearance.islandGap.roomy') },
])

/** Theme tiles draw the current layout; layout tiles draw the current theme. */
const themes = computed(() => (['dark', 'light', 'system'] as const)
  .map(value => ({ value: value as Theme, label: t(`appearance.theme.${value}`), look: ws.layout, theme: value })))
const layouts = computed(() => (['islands', 'classic'] as const)
  .map(value => ({ value: value as Layout, label: t(`appearance.layout.${value}`), look: value })))

const builtinSchemes = computed<Array<{ value: ColorScheme; label: string }>>(() => [
  { value: 'mango', label: t('appearance.scheme.names.mango') },
  { value: 'dusk', label: t('appearance.scheme.names.dusk') },
  { value: 'fjord', label: t('appearance.scheme.names.fjord') },
  { value: 'midnight', label: t('appearance.scheme.names.midnight') },
  { value: 'iris', label: t('appearance.scheme.names.iris') },
  { value: 'ember', label: t('appearance.scheme.names.ember') },
  { value: 'fern', label: t('appearance.scheme.names.fern') },
  { value: 'ripen', label: t('appearance.scheme.names.ripen') },
  { value: 'blush', label: t('appearance.scheme.names.blush') },
  { value: 'grove', label: t('appearance.scheme.names.grove') },
  { value: 'blue', label: t('appearance.scheme.names.blue') },
  { value: 'teal', label: t('appearance.scheme.names.teal') },
  { value: 'green', label: t('appearance.scheme.names.green') },
  { value: 'purple', label: t('appearance.scheme.names.purple') },
  { value: 'pink', label: t('appearance.scheme.names.pink') },
  { value: 'red', label: t('appearance.scheme.names.red') },
  { value: 'slate', label: t('appearance.scheme.names.slate') },
  { value: 'uchiha', label: t('appearance.scheme.names.uchiha') },
  { value: 'graphite', label: t('appearance.scheme.names.graphite') },
  { value: 'ink', label: t('appearance.scheme.names.ink') },
  { value: 'cocoa', label: t('appearance.scheme.names.cocoa') },
  { value: 'neon', label: t('appearance.scheme.names.neon') },
  { value: 'solar', label: t('appearance.scheme.names.solar') },
])
/** Mango's schemes, then the ones plugins add (named by their plugin in the tooltip). */
const schemes = computed<Array<{ value: SchemeId; label: string; swatch?: string; hint?: string }>>(() => [
  ...builtinSchemes.value,
  ...reg.schemes.map(s => ({
    value: s.fullId as SchemeId,
    label: s.label,
    ...(typeof s.swatch === 'string' && /^[#\w(),.%\s/-]{1,64}$/.test(s.swatch) ? { swatch: s.swatch } : {}),
    hint: t('appearance.scheme.from', { plugin: pluginNames[s.pluginId] ?? s.pluginId }),
  })),
])
/** A plugin scheme whose plugin is not running shows as what applies: Mango. */
const schemeShown = computed(() => effectiveScheme(ws.scheme, isPluginSchemeRegistered) as SchemeId)
const schemeWords = computed(() => schemes.value.map(s => s.label).join(' '))

const uiFonts = computed<Array<{ value: UiFont; label: string }>>(() => [
  { value: 'inter', label: 'Inter' },
  { value: 'geist', label: 'Geist' },
  { value: 'dm-sans', label: 'DM Sans' },
  { value: 'manrope', label: 'Manrope' },
  { value: 'system', label: t('appearance.fontUi.system') },
])
const monoFonts = computed<Array<{ value: MonoFont; label: string }>>(() => [
  { value: 'jetbrains-mono', label: 'JetBrains Mono' },
  { value: 'fira-code', label: 'Fira Code' },
  { value: 'source-code-pro', label: 'Source Code Pro' },
  { value: 'geist-mono', label: 'Geist Mono' },
  { value: 'system', label: t('appearance.fontMono.system') },
])

const textSizes = computed<Array<{ value: TextSize; label: string }>>(() => [
  { value: 'small', label: t('appearance.textSize.small') },
  { value: 'default', label: t('appearance.textSize.default') },
  { value: 'large', label: t('appearance.textSize.large') },
  { value: 'xlarge', label: t('appearance.textSize.xlarge') },
])

const corners = computed<Array<{ value: Corners; label: string }>>(() => [
  { value: 'sharp', label: t('appearance.corners.sharp') },
  { value: 'default', label: t('appearance.corners.default') },
  { value: 'round', label: t('appearance.corners.round') },
])

const motions = computed<Array<{ value: Motion; label: string }>>(() => [
  { value: 'system', label: t('appearance.motion.system') },
  { value: 'full', label: t('appearance.motion.full') },
  { value: 'reduced', label: t('appearance.motion.reduced') },
])
</script>

<template>
  <SettingsSection :title="t('settings.nav.appearance')" :description="t('appearance.description')">
    <SettingsGroup :title="t('appearance.theme.label')">
      <SettingsLayoutPicker :model-value="ws.theme" :options="themes" :label="t('appearance.theme.label')" @update:model-value="ws.setTheme" />
      <SettingsRow :label="t('appearance.scheme.label')" :hint="t('appearance.scheme.hint')" :keywords="schemeWords">
        <template #default="{ labelId }">
          <SettingsSchemePicker
            :model-value="schemeShown"
            :options="schemes"
            :labelledby="labelId"
            @update:model-value="ws.setScheme"
          />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('appearance.layout.heading')">
      <SettingsLayoutPicker :model-value="ws.layout" :options="layouts" :label="t('appearance.layout.heading')" @update:model-value="ws.setLayout" />
      <SettingsRow :label="t('appearance.builder.title')" :hint="t(ws.hasProject ? 'appearance.builder.hint' : 'appearance.builder.project')">
        <UiButton :disabled="!ws.hasProject" @click="ws.layoutDraft = workbenchOf(ws.workbench); ws.settings = null">
          {{ t('appearance.builder.start') }}
        </UiButton>
      </SettingsRow>
      <SettingsRow v-if="islands" :label="t('appearance.islandGap.label')">
        <template #default="{ labelId }">
          <SettingsSegmented :model-value="ws.islandGap" :options="islandGaps" :labelledby="labelId" @update:model-value="ws.setIslandGap" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('appearance.corners.label')">
        <template #default="{ labelId }">
          <SettingsSegmented :model-value="ws.corners" :options="corners" :labelledby="labelId" @update:model-value="ws.setCorners" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('appearance.text')">
      <SettingsRow :label="t('appearance.fontUi.label')">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="ws.fontUi" :options="uiFonts" :labelledby="labelId" :label="t('appearance.fontUi.label')" @update:model-value="v => ws.setFonts({ ui: v })" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('appearance.fontMono.label')" :hint="t('appearance.fontMono.hint')">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="ws.fontMono" :options="monoFonts" :labelledby="labelId" :label="t('appearance.fontMono.label')" @update:model-value="v => ws.setFonts({ mono: v })" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('appearance.textSize.label')" :hint="t('appearance.textSize.hint')">
        <template #default="{ labelId }">
          <SettingsSegmented :model-value="ws.textSize" :options="textSizes" :labelledby="labelId" @update:model-value="ws.setTextSize" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('appearance.motionHead')">
      <SettingsRow :label="t('appearance.motion.label')" :hint="t('appearance.motion.hint')">
        <template #default="{ labelId }">
          <SettingsSegmented :model-value="ws.motion" :options="motions" :labelledby="labelId" @update:model-value="ws.setMotion" />
        </template>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
