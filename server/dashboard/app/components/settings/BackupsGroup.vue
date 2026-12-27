<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import { fullDateTime } from '~/utils/time'
import { api } from '@/api/http'
import type { Backup } from '@/api/types'
import { sizeText } from '@/utils/words'

const { t } = useI18n()
const { data, error, loading, load } = useRead(() => api<Backup[]>('GET', '/api/backups'))
const { busy, error: failed, run } = useDo()
const now = () => run('backup', async () => { await api('POST', '/api/backups'); await load() })
</script>

<template>
  <SettingsGroup :title="t('dashboard.settings.backups')" :note="t('dashboard.settings.backupsHint')">
    <template #actions><UiButton variant="ghost" size="sm" :loading="!!busy" @click="now">{{ t('dashboard.settings.backupNow') }}</UiButton></template>
    <FormError v-if="failed" class="bk" :text="`${t('dashboard.settings.backupFailed')}. ${failed}`" />
    <PageState v-if="!data" :error="error" :busy="loading" @retry="load" />
    <p v-else-if="!data.length" class="bk m-quiet">{{ t('dashboard.settings.backupsNone') }}</p>
    <SettingsItem v-for="b in data ?? []" :key="b.name" :name="fullDateTime(b.createdAt)" :meta="[b.name]"><span class="m-second">{{ sizeText(b.size) }}</span></SettingsItem>
  </SettingsGroup>
</template>

<style scoped>
.bk { margin: 0; padding: 4px 24px 8px; }
@media (max-width: 720px) { .bk { padding: 4px 16px 8px; } }
</style>
