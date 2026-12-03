<script setup lang="ts">
import { Check, Copy } from 'lucide-vue-next'
import { isTauri } from '~/composables/useBackend'
import { formatLocale } from '~/i18n'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'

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
/** The async clipboard can be refused (no permission, unfocused webview); the old copy command still works then. */
function copyFallback(text: string) {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
  document.body.appendChild(area)
  area.select()
  const ok = document.execCommand('copy')
  area.remove()
  return ok
}
async function copyInfo() {
  const text = build.summary(tauri.value ? [`Tauri ${tauri.value}`] : [])
  let ok = false
  try { await navigator.clipboard.writeText(text); ok = true } catch { ok = copyFallback(text) }
  if (!ok) return // nothing took it; the values stay selectable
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
        <Check v-if="copied" /><Copy v-else />{{ copied ? t('common.actions.copied') : t('common.actions.copy') }}
      </UiButton>
    </template>

    <SettingsRow :label="t('settings.about.version')" :keywords="build.dev ? t('settings.about.dev') : undefined">
      <span class="value tabular selectable">{{ build.version }}</span>
      <span v-if="build.dev" class="tag" :title="t('settings.about.devHint')">{{ t('settings.about.dev') }}</span>
    </SettingsRow>
    <SettingsRow v-if="build.commit" :label="t('settings.about.commit')">
      <span class="value mono selectable">{{ build.commit }}</span>
    </SettingsRow>
    <SettingsRow v-if="builtOn" :label="t('settings.about.built')">
      <span class="value tabular">{{ builtOn }}</span>
    </SettingsRow>
    <SettingsRow v-if="tauri" label="Tauri">
      <span class="value tabular selectable">{{ tauri }}</span>
    </SettingsRow>
  </SettingsGroup>
</template>

<style scoped>
.value { font-size: var(--text-sm); color: var(--fg-subtle); }
.mono { font-family: var(--font-mono); font-size: var(--text-xs); }
.tag {
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-2xs);
  font-weight: 500;
  color: var(--fg-subtle);
  white-space: nowrap;
}
</style>
