<script setup lang="ts">
import { CircleArrowUp, ExternalLink, RotateCw, Settings } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { useUpdater } from '~/stores/updater'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { openExternal } from '~/composables/useBackend'
import { releaseUrl } from '~/utils/releases'

/** Titlebar entry for a newer release: shows while one is available or installing. */
const { t } = useI18n()
const up = useUpdater()
const ws = useWorkspace()
const threads = useThreads()

const running = computed(() => threads.threads.filter(t => t.status === 'running' || t.status === 'queued').length)

const items = computed<MenuItem[]>(() => {
  const v = up.update?.version
  return [
    {
      label: up.installFailed ? t('shell.update.again') : t('shell.update.restart'),
      hint: running.value ? t('shell.update.stops', running.value) : v,
      icon: up.installFailed ? RotateCw : CircleArrowUp,
      onSelect: () => up.install(),
    },
    { label: t('shell.update.notes'), icon: ExternalLink, onSelect: () => v && openExternal(releaseUrl(v)) },
    { label: t('shell.update.settings'), icon: Settings, divider: true, onSelect: () => ws.openSettings('maintenance') },
  ]
})

const label = computed(() => {
  if (up.phase === 'restarting') return t('shell.update.restarting')
  if (up.phase === 'downloading') return up.fraction === null ? t('shell.update.updating') : t('shell.update.updatingPercent', { percent: Math.round(up.fraction * 100) })
  if (up.installFailed) return t('shell.update.failed')
  return t('shell.update.label')
})
const working = computed(() => up.phase === 'downloading' || up.phase === 'restarting')
const title = computed(() => up.installFailed ? up.error ?? undefined : up.update ? t('shell.update.available', { version: up.update.version }) : undefined)
</script>

<template>
  <span v-if="working" class="upd" role="status" aria-live="polite">{{ label }}</span>
  <UiMenu v-else-if="up.update && up.phase !== 'checking'" :items="items" :width="264" placement="bottom-end" :label="t('shell.update.label')">
    <template #default="{ toggle, open }">
      <UiButton variant="ghost" size="sm" aria-haspopup="menu" :aria-expanded="open" :title="open ? undefined : title" @click="toggle()">
        <CircleArrowUp /><span :class="{ 'is-fail': up.installFailed }">{{ label }}</span>
      </UiButton>
    </template>
  </UiMenu>
</template>

<style scoped>
.upd { padding: 0 8px; color: var(--fg-muted); white-space: nowrap; }
</style>
