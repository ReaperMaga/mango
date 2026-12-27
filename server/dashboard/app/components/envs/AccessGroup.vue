<script setup lang="ts">
import EnvAccess from '~/components/envs/EnvAccess.vue'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import { useEnvironments } from '~/stores/environments'
import type { EnvHost } from '~/types/ipc'
import type { EnvGuests, EnvGuestsChange } from '~/types/mangoCloud'
import { api } from '@/api/http'
import { reason } from '@/api/errors'

/** On an environment's page: who on this server may use it, for its owner to say; for everyone else, whose it is. */
const props = defineProps<{ host: EnvHost }>()
const { t } = useI18n()
const envs = useEnvironments()
const owner = computed(() => props.host.access?.owner ?? null)

const at = computed(() => `/api/envs/${encodeURIComponent(props.host.id)}/people`)
async function ask<T>(method: 'GET' | 'PUT' | 'DELETE', path: string) {
  try { return await api<T>(method, path) } catch (e) { throw new Error(reason(e)) }
}
const load = () => ask<EnvGuests>('GET', at.value)
async function letIn(person: string, allow: boolean) {
  const now = await ask<EnvGuestsChange>(allow ? 'PUT' : 'DELETE', `${at.value}/${encodeURIComponent(person)}`)
  const host = envs.host(props.host.id)
  if (host) host.access = { owner: null, people: now.people.map(p => p.name) }
  return now
}
</script>

<template>
  <SettingsGroup :title="t('envs.access.title')" :note="owner ? t('envs.access.theirs', { name: owner.name }) : undefined" bare>
    <EnvAccess v-if="!owner" :key="host.id" :name="host.name" :load="load" :let-in="letIn" />
  </SettingsGroup>
</template>
