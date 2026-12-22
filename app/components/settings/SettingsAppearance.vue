<script setup lang="ts">
import { workbenchOf } from '~/utils/workbench'
import { useWorkspace, type ColorScheme, type SchemeId, type Corners, type MonoFont, type Motion, type TextSize, type Theme, type UiFont } from '~/stores/workspace'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSchemePicker, { type SchemeGroup, type SchemeOption } from './SettingsSchemePicker.vue'
import { effectiveScheme } from '~/plugin-host/ids'
import { isPluginSchemeRegistered, pluginNames, reg } from '~/plugin-host/registry'

const { t } = useI18n()
const ws = useWorkspace()

const themes = computed(() => (['dark', 'light', 'system'] as const).map(value => ({ value: value as Theme, label: t(`appearance.theme.${value}`) })))

/** Which group each of Mango's schemes shows in, in the order it shows there. A record, so a new one can't be left out. */
const schemeKind: Record<ColorScheme, 'solid' | 'gradient'> = {
  mango: 'solid', slate: 'solid', blue: 'solid', teal: 'solid', green: 'solid', purple: 'solid', pink: 'solid', red: 'solid',
  uchiha: 'solid', ink: 'solid', cocoa: 'solid', neon: 'solid', solar: 'solid',
  dusk: 'gradient', fjord: 'gradient', midnight: 'gradient', iris: 'gradient', ember: 'gradient', fern: 'gradient', ripen: 'gradient', blush: 'gradient', grove: 'gradient',
}
const builtIn = (kind: 'solid' | 'gradient'): SchemeOption[] => (Object.keys(schemeKind) as ColorScheme[])
  .filter(value => schemeKind[value] === kind)
  .map(value => ({ value, label: t(`appearance.scheme.names.${value}`) }))
/** Then the ones plugins add (named by their plugin in the tooltip). */
const schemeGroups = computed<SchemeGroup[]>(() => [
  { id: 'solid', label: t('appearance.scheme.groups.solid'), options: builtIn('solid') },
  { id: 'gradient', label: t('appearance.scheme.groups.gradient'), options: builtIn('gradient'), gradient: true },
  {
    id: 'plugins',
    label: t('appearance.scheme.groups.plugins'),
    options: reg.schemes.map(s => ({
      value: s.fullId as SchemeId,
      label: s.label,
      ...(typeof s.swatch === 'string' && /^[#\w(),.%\s/-]{1,64}$/.test(s.swatch) ? { swatch: s.swatch } : {}),
      hint: t('appearance.scheme.from', { plugin: pluginNames[s.pluginId] ?? s.pluginId }),
    })),
  },
].filter(g => g.options.length))
/** A plugin scheme whose plugin is not running shows as what applies: Mango. */
const schemeShown = computed(() => effectiveScheme(ws.scheme, isPluginSchemeRegistered) as SchemeId)
const schemeWords = computed(() => schemeGroups.value.flatMap(g => [g.label, ...g.options.map(o => o.label)]).join(' '))

const uiFonts = computed<Array<{ value: UiFont; label: string }>>(() => [
  { value: 'geist', label: 'Geist' },
  { value: 'inter', label: 'Inter' },
  { value: 'dm-sans', label: 'DM Sans' },
  { value: 'manrope', label: 'Manrope' },
  { value: 'system', label: t('appearance.fontUi.system') },
])
const monoFonts = computed<Array<{ value: MonoFont; label: string }>>(() => [
  { value: 'geist-mono', label: 'Geist Mono' },
  { value: 'jetbrains-mono', label: 'JetBrains Mono' },
  { value: 'fira-code', label: 'Fira Code' },
  { value: 'source-code-pro', label: 'Source Code Pro' },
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
      <SettingsRow :label="t('appearance.theme.mode')">
        <template #default="{ labelId }">
          <UiSegmented :model-value="ws.theme" :options="themes" :labelledby="labelId" @update:model-value="ws.setTheme" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('appearance.scheme.label')" :hint="t('appearance.scheme.hint')" :keywords="schemeWords" stacked>
        <template #default="{ labelId }">
          <SettingsSchemePicker
            :model-value="schemeShown"
            :groups="schemeGroups"
            :labelledby="labelId"
            @update:model-value="ws.setScheme"
          />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('appearance.text')">
      <SettingsRow :label="t('appearance.fontUi.label')">
        <template #default="{ labelId }">
          <UiSelect :model-value="ws.fontUi" :options="uiFonts" :labelledby="labelId" :label="t('appearance.fontUi.label')" @update:model-value="v => ws.setFonts({ ui: v })" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('appearance.fontMono.label')" :hint="t('appearance.fontMono.hint')">
        <template #default="{ labelId }">
          <UiSelect :model-value="ws.fontMono" :options="monoFonts" :labelledby="labelId" :label="t('appearance.fontMono.label')" @update:model-value="v => ws.setFonts({ mono: v })" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('appearance.textSize.label')" :hint="t('appearance.textSize.hint')">
        <template #default="{ labelId }">
          <UiSegmented :model-value="ws.textSize" :options="textSizes" :labelledby="labelId" @update:model-value="ws.setTextSize" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('appearance.window')">
      <SettingsRow :label="t('appearance.corners.label')">
        <template #default="{ labelId }">
          <UiSegmented :model-value="ws.corners" :options="corners" :labelledby="labelId" @update:model-value="ws.setCorners" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('appearance.motion.label')" :hint="t('appearance.motion.hint')">
        <template #default="{ labelId }">
          <UiSelect :model-value="ws.motion" :options="motions" :labelledby="labelId" :label="t('appearance.motion.label')" @update:model-value="ws.setMotion" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('appearance.builder.title')" :hint="t(ws.hasProject ? 'appearance.builder.hint' : 'appearance.builder.project')">
        <UiButton :disabled="!ws.hasProject" @click="ws.layoutDraft = workbenchOf(ws.workbench); ws.settings = null">
          {{ t('appearance.builder.start') }}
        </UiButton>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
