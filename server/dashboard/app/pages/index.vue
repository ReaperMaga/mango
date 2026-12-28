<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { isGuest } from '~/composables/envAccess'
import { directState, hostState, machineState, useEnvironments } from '~/stores/environments'
import { api } from '@/api/http'
import type { Backup, Device } from '@/api/types'
import { useSession } from '@/stores/session'
import { LORE_TONE } from '@/utils/lore'

/** What runs here and what needs someone, each a step to its page. */
const { t } = useI18n()
useTitle(() => t('dashboard.nav.overview'))
const session = useSession()
const envs = useEnvironments()

const { data, error, loading, load } = useRead(async () => {
  const [info, devices, backups, assets] = await Promise.all([
    session.loadInfo(),
    api<Device[]>('GET', '/api/devices'),
    session.admin ? api<Backup[]>('GET', '/api/backups') : null,
    // Not worth failing the page for.
    api<{ collections: unknown[] }>('GET', '/api/assets/collections').catch(() => null),
    envs.load(),
  ])
  for (const h of envs.hosts) if (!envs.probes[h.id] && !envs.probing[h.id]) void envs.probe(h.id)
  return { info, devices, backups, collections: assets?.collections.length ?? null }
})

const machines = computed(() => envs.hosts.map((h) => {
  const [probe, busy] = [envs.probes[h.id], !!envs.probing[h.id]]
  return { id: h.id, name: h.name, guest: isGuest(h), state: h.direct ? directState(h, probe, busy) : h.machine ? machineState(probe, busy) : hostState(probe, busy) }
}))
const away = computed(() => machines.value.filter(m => m.state.tone === 'bad'))

interface Todo { key: string; name: string; hint?: string; to: string }
const todos = computed<Todo[]>(() => {
  const d = data.value
  if (!d) return []
  const out: Todo[] = []
  // Someone else's is theirs to look after.
  for (const m of machines.value.filter(m => !m.guest)) {
    if (m.state.tone === 'bad') out.push({ key: m.id, name: t('dashboard.overview.machineDown', { name: m.name }), to: `/environments/${m.id}` })
    if (m.state.tone === 'setup') out.push({ key: m.id, name: t('dashboard.overview.machineSetup', { name: m.name }), to: `/environments/${m.id}` })
  }
  if (session.admin) {
    if (d.info.lore.state === 'failed') out.push({ key: 'lore', name: t('dashboard.overview.loreFailed'), to: '/lore' })
    if (d.info.lore.state === 'stopped') out.push({ key: 'lore', name: t('dashboard.overview.loreStopped'), to: '/lore' })
    if (d.info.update) out.push({ key: 'update', name: t('dashboard.overview.update', { version: d.info.update.latest }), hint: t('dashboard.overview.updateText', { version: d.info.version }), to: '/settings' })
    if (d.backups && !d.backups.length) out.push({ key: 'backup', name: t('dashboard.overview.noBackup'), hint: t('dashboard.overview.noBackupText'), to: '/settings' })
  }
  return out
})
const unconnected = computed(() => !!data.value && !data.value.devices.some(d => d.person.id === session.me?.id && d.kind !== 'lore'))
const address = computed(() => session.state?.publicUrl ?? location.origin)
</script>

<template>
  <SettingsSection :title="t('dashboard.nav.overview')">
    <PageState v-if="!data" :error="error" :busy="loading" @retry="load" />
    <template v-else>
      <SettingsGroup v-if="todos.length" :title="t('dashboard.overview.todo')">
        <SettingsItem v-for="x in todos" :key="x.key" :name="x.name" :meta="[x.hint]" to @open="navigateTo(x.to)" />
      </SettingsGroup>

      <SettingsGroup :title="t('dashboard.overview.running')">
        <NuxtLink to="/lore" class="m-it is-flat is-go">
          <span class="m-cut">{{ t('dashboard.overview.lore') }}</span>
          <span class="m-it__d m-cut">{{ data.info.lore.url ?? '' }}</span>
          <span class="m-it__e"><UiStatus :tone="LORE_TONE[data.info.lore.state]">{{ t(`dashboard.lore.states.${data.info.lore.state}`) }}</UiStatus><ChevronRight aria-hidden="true" /></span>
        </NuxtLink>
        <NuxtLink to="/environments" class="m-it is-flat is-go">
          <span class="m-cut">{{ t('dashboard.overview.environments') }}</span>
          <span class="m-it__d m-cut">{{ machines.length ? t('dashboard.overview.machines', machines.length) : t('dashboard.overview.noMachines') }}</span>
          <span class="m-it__e"><UiStatus v-if="away.length" tone="bad">{{ t('dashboard.overview.notReached', { n: away.length }) }}</UiStatus><ChevronRight aria-hidden="true" /></span>
        </NuxtLink>
        <NuxtLink to="/assets" class="m-it is-flat is-go">
          <span class="m-cut">{{ t('dashboard.overview.assets') }}</span>
          <span class="m-it__d m-cut">{{ data.collections == null ? '' : data.collections ? t('dashboard.overview.collections', data.collections) : t('dashboard.overview.noCollections') }}</span>
          <span class="m-it__e"><ChevronRight aria-hidden="true" /></span>
        </NuxtLink>
        <NuxtLink to="/planner" class="m-it is-flat is-go">
          <span class="m-cut">{{ t('dashboard.overview.planner') }}</span>
          <span class="m-it__d m-cut">{{ data.info.planner.url }}</span>
          <span class="m-it__e"><UiStatus tone="good">{{ t('dashboard.overview.ready') }}</UiStatus><ChevronRight aria-hidden="true" /></span>
        </NuxtLink>
      </SettingsGroup>

      <SettingsGroup :title="t('dashboard.overview.connect')" :note="t('dashboard.overview.connectText')">
        <EnvFact :label="t('dashboard.overview.address')" :value="address">
          <template #end>
            <UiStatus v-if="unconnected" tone="warn">{{ t('dashboard.overview.noDevices') }}</UiStatus>
            <CopyButton :value="address" :what="address" />
          </template>
        </EnvFact>
      </SettingsGroup>
    </template>
  </SettingsSection>
</template>
