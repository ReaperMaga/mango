<script setup lang="ts">
import { CircleArrowUp, ExternalLink, RotateCw } from 'lucide-vue-next'
import { useUpdater } from '~/stores/updater'
import { openExternal } from '~/composables/useBackend'
import { releaseUrl, RELEASES_URL } from '~/utils/releases'
import { useNow } from '~/utils/time'
import { formatLocale } from '~/i18n'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSwitch from './SettingsSwitch.vue'

/** Settings > Maintenance: check for, and install, a newer release from GitHub. */
const { t } = useI18n()
const up = useUpdater()
const build = useBuildInfo()
const now = useNow()

function ago(ts: number) {
  const m = Math.round((now.value - ts) / 60_000)
  if (m < 1) return t('common.time.justNow')
  if (m < 60) return t('common.time.minAgo', { n: m })
  const h = Math.round(m / 60)
  return h < 24 ? t('common.time.hAgo', { n: h }) : new Date(ts).toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short' })
}
const released = computed(() => up.update?.dateMs
  ? new Date(up.update.dateMs).toLocaleDateString(formatLocale(), { year: 'numeric', month: 'short', day: 'numeric' })
  : null)

const working = computed(() => up.phase === 'downloading' || up.phase === 'restarting')

const status = computed(() => {
  switch (up.phase) {
    case 'checking': return t('settings.updates.checking')
    case 'downloading': return up.fraction === null ? t('settings.updates.downloading') : t('settings.updates.downloadingPercent', { percent: Math.round(up.fraction * 100) })
    case 'restarting': return t('settings.updates.installing')
  }
  if (up.update) {
    return released.value
      ? t('settings.updates.availableReleased', { version: up.update.version, date: released.value })
      : t('settings.updates.available', { version: up.update.version })
  }
  if (up.lastChecked) return t('settings.updates.latest', { version: build.version })
  return t('settings.updates.current', { version: build.version })
})
/** Under the status: when it was last checked, or what installing does. */
const detail = computed(() => {
  if (up.phase === 'checking' || working.value) return undefined
  if (up.update) return t('settings.updates.stops')
  if (up.lastChecked) return t('settings.updates.checked', { ago: ago(up.lastChecked) })
  return undefined
})
</script>

<template>
  <SettingsGroup :title="t('settings.updates.title')" :note="build.dev ? t('settings.updates.dev') : undefined">
    <SettingsRow :label="status" :keywords="t('settings.updates.checkNow')">
      <template #label><span role="status" aria-live="polite">{{ status }}</span></template>
      <template v-if="detail || (up.phase === 'error' && up.error) || up.installFailed" #hint>
        <span v-if="up.phase === 'error' && up.error" class="error selectable">{{ `${up.error} ` }}</span>
        <template v-else-if="detail">{{ `${detail} ` }}</template>
        <i18n-t v-if="up.installFailed" keypath="settings.updates.manual" tag="span" scope="global">
          <template #link><a :href="RELEASES_URL" class="link" @click.prevent="openExternal(RELEASES_URL)">{{ t('settings.updates.githubReleases') }}</a></template>
        </i18n-t>
      </template>

      <span v-if="working" class="track" aria-hidden="true">
        <span class="fill" :class="{ 'is-unknown': up.fraction === null }" :style="up.fraction === null ? undefined : { transform: `scaleX(${up.fraction})` }" />
      </span>
      <template v-else-if="up.update">
        <UiButton size="sm" variant="ghost" @click="openExternal(releaseUrl(up.update.version))">
          <ExternalLink />{{ t('settings.updates.notes') }}
        </UiButton>
        <UiButton size="sm" variant="primary" @click="up.install()">
          <CircleArrowUp />{{ up.installFailed ? t('common.actions.retry') : t('settings.updates.install') }}
        </UiButton>
      </template>
      <UiButton v-else size="sm" variant="ghost" :loading="up.phase === 'checking'" @click="up.check(true)">
        <RotateCw v-if="up.phase !== 'checking'" />{{ t('settings.updates.checkNow') }}
      </UiButton>
    </SettingsRow>

    <SettingsRow :label="t('settings.updates.auto')" :hint="t('settings.updates.autoHint')">
      <template #default="{ labelId }">
        <SettingsSwitch :model-value="up.autoCheck" :labelledby="labelId" @update:model-value="up.setAutoCheck" />
      </template>
    </SettingsRow>
  </SettingsGroup>
</template>

<style scoped>
.error { color: var(--ripe-error-fg); }
.link { color: var(--accent-ink); text-underline-offset: 2px; }

.track {
  position: relative;
  width: 160px;
  height: 4px;
  overflow: hidden;
  border-radius: var(--radius-pill);
  background: var(--bg-active);
}
.fill {
  position: absolute;
  inset: 0;
  background: var(--paint-accent);
  border-radius: inherit;
  transform-origin: left;
  transition: transform var(--dur-med) var(--ease-out);
}
/* Size unknown: a short segment sweeps across instead. */
.fill.is-unknown { right: auto; width: 30%; animation: sweep 1.2s var(--ease-in-out) infinite; }
@keyframes sweep { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
@media (prefers-reduced-motion: reduce) {
  .fill { transition: none; }
  .fill.is-unknown { animation: none; width: 100%; opacity: 0.5; }
}
</style>
