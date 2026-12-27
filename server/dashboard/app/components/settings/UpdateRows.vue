<script setup lang="ts">
import SettingsRow from '~/components/settings/SettingsRow.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { longAgo, useNow } from '~/utils/time'
import { useWorkspace } from '~/stores/workspace'
import { api } from '@/api/http'
import type { UpdateInfo } from '@/api/types'
import { useSession } from '@/stores/session'

/**
 * Which version runs, looking for a newer one, and getting it: the owner has the server do it, now or by itself at night. The server restarts
 * for it, so for a moment nothing answers; once another version does, the page loads anew, as its own code is the old one's.
 */
const { t } = useI18n()
const session = useSession()
const ws = useWorkspace()
const { data: info, error: readError, loading, load } = useRead(() => api<UpdateInfo>('GET', '/api/update'))
const { busy, error, run } = useDo()
const now = useNow()
const owner = computed(() => session.me?.role === 'owner')

const going = computed(() => info.value?.run?.state === 'running')
let timer: ReturnType<typeof setTimeout> | undefined
function follow() {
  clearTimeout(timer)
  if (going.value) timer = setTimeout(async () => { if (!session.down) await load(); follow() }, 1500)
}
watch(going, follow)
onBeforeUnmount(() => clearTimeout(timer))
watch(() => info.value?.version, (now, before) => { if (before && now && now !== before) location.reload() })

/** Said until that release, or a newer one, runs after all. */
const failed = computed(() => {
  const [i, r] = [info.value, info.value?.run]
  if (!i || r?.state !== 'failed' || r.to === i.version) return null
  const known = ['download', 'start', 'not_started'] as const
  const why = known.find(k => k === r.reason) ?? 'other'
  return `${r.to ? t('dashboard.settings.updateFailed', { version: r.to }) : t('dashboard.settings.updateFailedAny')} ${t(`dashboard.settings.updateWhy.${why}`)}`
})

const ask = () => {
  const to = info.value?.update?.latest
  if (!to) return
  ws.confirm = {
    title: t('dashboard.settings.updateTitle', { version: to }),
    body: t('dashboard.settings.updateBody'),
    label: t('dashboard.settings.updateNow'),
    run: () => void run('update', async () => { info.value = await api<UpdateInfo>('POST', '/api/update') }),
  }
}
const check = () => run('check', async () => { info.value = await api<UpdateInfo>('POST', '/api/update/check') })
const setAuto = (auto: boolean) => run('auto', async () => { info.value = await api<UpdateInfo>('PUT', '/api/update', { auto }) })
</script>

<template>
  <PageState v-if="!info" :error="readError" :busy="loading" @retry="load" />
  <template v-else>
    <EnvFact :label="t('dashboard.settings.version')" :value="info.update || !info.checks || !info.checkedAt ? info.version : t('dashboard.settings.newest', { version: info.version })">
      <template v-if="going || info.update || info.checks" #end>
        <UiStatus v-if="going" tone="busy" role="status">{{ info.run?.to ? t('dashboard.settings.updatingTo', { version: info.run.to }) : t('dashboard.settings.updating') }}</UiStatus>
        <template v-else-if="info.update">
          <UiStatus tone="warn">{{ t('dashboard.settings.updateTo', { latest: info.update.latest }) }}</UiStatus>
          <UiButton v-if="info.possible && owner" size="sm" :loading="busy === 'update'" @click="ask">{{ t('dashboard.settings.updateNow') }}</UiButton>
          <a class="btn btn--ghost btn--sm" :href="info.update.url" target="_blank" rel="noopener noreferrer">{{ info.possible ? t('dashboard.settings.updateNews') : t('dashboard.settings.updateHow') }}</a>
        </template>
        <template v-else>
          <span class="ago" role="status">{{ info.checkedAt ? t('dashboard.settings.checked', { ago: longAgo(info.checkedAt, now) }) : '' }}</span>
          <UiButton variant="ghost" size="sm" :loading="busy === 'check'" @click="check">{{ t('dashboard.settings.check') }}</UiButton>
        </template>
      </template>
      <template v-if="failed || (info.update && info.possible && !owner && !going)" #below>
        <p v-if="failed && !going" class="up up--bad selectable" role="alert">{{ failed }}</p>
        <p v-if="info.update && !owner" class="up">{{ t('dashboard.settings.updateOwner') }}</p>
      </template>
    </EnvFact>
    <SettingsRow v-if="info.possible && info.checks" v-slot="{ labelId }" :label="t('dashboard.settings.updateAuto')" :hint="t('dashboard.settings.updateAutoHint')">
      <UiSwitch :model-value="info.auto" :labelledby="labelId" :disabled="!owner || !!busy" @update:model-value="setAuto" />
    </SettingsRow>
    <FormError class="up" :text="error" />
  </template>
</template>

<style scoped>
.up { max-width: 72ch; margin: 0; padding: 0 24px 12px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-muted); text-wrap: pretty; }
.ago { font-size: var(--text-xs); color: var(--fg-muted); }
.up--bad { color: var(--ripe-error-fg); }
@media (max-width: 720px) { .up { padding: 0 16px 12px; } }
</style>
