<script setup lang="ts">
import { isTauri } from '~/composables/useBackend'
import { formatLocale } from '~/i18n'
import SettingsGroup from './SettingsGroup.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { copyText } from '~/utils/clipboard'

const { t } = useI18n()

/** Settings > Maintenance: the version running, the commit and build it came from. */
const build = useBuildInfo()
const builtOn = computed(() => (build.dev ? '' : new Date(build.builtAt).toLocaleDateString(formatLocale(), { year: 'numeric', month: 'short', day: 'numeric' })))
/** The desktop shell's runtime; the browser preview has none. */
const tauri = ref<string | null>(null)
onMounted(async () => {
  if (!isTauri()) return
  try {
    const { getTauriVersion } = await import('@tauri-apps/api/app')
    tauri.value = await getTauriVersion()
  } catch { /* the line is simply left out */ }
})

const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
async function copyInfo() {
  const text = build.summary(tauri.value ? [`Tauri ${tauri.value}`] : [])
  if (!(await copyText(text))) return // nothing took it; the values stay selectable
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copied.value = false), 1600)
}
onBeforeUnmount(() => clearTimeout(copiedTimer))
</script>

<template>
  <SettingsGroup :title="t('settings.about.title')">
    <template #actions>
      <UiButton size="sm" variant="ghost" :aria-label="copied ? t('settings.about.infoCopied') : t('settings.about.copyInfo')" @click="copyInfo">
        {{ copied ? t('common.actions.copied') : t('common.actions.copy') }}
      </UiButton>
    </template>

    <EnvFact :label="t('settings.about.version')" :value="build.dev ? `${build.version} · ${t('settings.about.dev')}` : build.version" />
    <EnvFact v-if="build.commit" :label="t('settings.about.commit')" :value="build.commit" mono />
    <EnvFact v-if="builtOn" :label="t('settings.about.built')" :value="builtOn" />
    <EnvFact v-if="tauri" label="Tauri" :value="tauri" />
    <template v-if="build.dev" #note>{{ t('settings.about.devHint') }}</template>
  </SettingsGroup>
</template>
