<script setup lang="ts">
import { Monitor, Smartphone, SquareTerminal } from 'lucide-vue-next'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import { useWorkspace } from '~/stores/workspace'
import { dayLabel, longAgo, useNow } from '~/utils/time'
import { api } from '@/api/http'
import type { Device } from '@/api/types'
import { useSession } from '@/stores/session'

const { t } = useI18n()
useTitle(() => t('dashboard.nav.devices'))
const session = useSession()
const ws = useWorkspace()
const now = useNow()

const { data, error, loading, load } = useRead(() => api<Device[]>('GET', session.admin ? '/api/devices?all=1' : '/api/devices'))
const mine = computed(() => (data.value ?? []).filter(d => d.person.id === session.me?.id))
const others = computed(() => (data.value ?? []).filter(d => d.person.id !== session.me?.id))
const ICON = { desktop: Monitor, phone: Smartphone, lore: SquareTerminal }
const meta = (d: Device) => [
  d.person.id === session.me?.id ? null : d.person.name,
  t(`dashboard.devices.kind.${d.kind}`),
  t('dashboard.devices.added', { day: dayLabel(d.createdAt, now.value) }),
  d.lastSeenAt ? t('dashboard.devices.used', { ago: longAgo(d.lastSeenAt, now.value) }) : t('dashboard.devices.unused'),
]
const groups = computed(() => [
  { key: 'mine', title: session.admin ? t('dashboard.devices.mine') : undefined, list: mine.value },
  ...(others.value.length ? [{ key: 'others', title: t('dashboard.devices.others'), list: others.value }] : []),
])

const { busy, error: failed, run } = useDo()
const left = ref<string[]>([])
function revoke(d: Device) {
  ws.confirm = {
    title: t('dashboard.devices.revokeTitle', { name: d.name }),
    body: d.kind === 'lore' ? t('dashboard.devices.revokeLore') : t('dashboard.devices.revokeBody'),
    label: t('dashboard.devices.revoke'),
    danger: true,
    run: () => void run(d.id, async () => {
      left.value = []
      left.value = (await api<{ unreachable?: string[] } | null>('DELETE', `/api/devices/${d.id}`))?.unreachable ?? []
      await load()
    }),
  }
}
const address = computed(() => session.state?.publicUrl ?? location.origin)
</script>

<template>
  <SettingsSection :title="t('dashboard.nav.devices')" :description="session.admin ? t('dashboard.devices.textAdmin') : t('dashboard.devices.text')">
    <PageState v-if="!data" :error="error" :busy="loading" @retry="load" />
    <template v-else>
      <div v-if="failed || left.length" class="m-strip" role="alert">
        <span class="m-grow">{{ failed ? `${t('dashboard.devices.failed')}. ${failed}` : t('dashboard.devices.left', { names: left.join(', ') }) }}</span>
        <UiButton variant="ghost" @click="failed = null; left = []">{{ t('common.actions.close') }}</UiButton>
      </div>
      <SettingsGroup v-for="g in groups" :key="g.key" :title="g.title" :note="g.list.length ? undefined : t('dashboard.devices.none')">
        <SettingsItem v-for="d in g.list" :key="d.id" :name="d.name" :meta="meta(d)">
          <template #icon><component :is="ICON[d.kind]" /></template>
          <UiButton variant="ghost" :aria-label="t('dashboard.devices.revokeOf', { name: d.name })" :loading="busy === d.id" :disabled="!!busy" @click="revoke(d)">{{ t('dashboard.devices.revoke') }}</UiButton>
        </SettingsItem>
      </SettingsGroup>
      <SettingsGroup :title="t('dashboard.overview.connect')" :note="t('dashboard.overview.connectText')">
        <div class="m-set is-stacked"><div class="m-set__c"><CopyBox :value="address" :what="address" /></div></div>
      </SettingsGroup>
    </template>
  </SettingsSection>
</template>
