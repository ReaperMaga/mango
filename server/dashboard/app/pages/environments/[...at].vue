<script setup lang="ts">
import SettingsEnvironments from '~/components/settings/SettingsEnvironments.vue'
import { useEnvJobs } from '~/stores/envJobs'
import { envLabels } from '~/composables/envProjects'
import { singleOf, useEnvironments } from '~/stores/environments'
import { useWorkspace } from '~/stores/workspace'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import { useSession } from '@/stores/session'

/**
 * The desktop's Environments, whole. It keeps where it is in `ws.settingsPage` (`<server>` or `<server>/<environment>`),
 * and this page keeps that and the address in step, so links, back and forward work.
 */
definePageMeta({ key: 'environments', admin: true })
const { t } = useI18n()
const ws = useWorkspace()
const envs = useEnvironments()
const jobs = useEnvJobs()
const route = useRoute()
const session = useSession()

/** The list first: a list that could not be read must not look like an empty one. Back from an outage, everything is looked at again. */
const { data: read, error, loading, load } = useRead(async () => {
  if (!session.admin) return true
  const again = !!read.value
  await envs.load()
  if (again) for (const h of envs.hosts) void envs.refreshHost(h.id)
  return true
})

const at = computed(() => [route.params.at ?? []].flat().filter(Boolean).join('/') || null)
useTitle(() => {
  if (!at.value) return t('envs.common.title')
  const [host, instance] = at.value.split('/')
  const l = envLabels(host!, instance ?? '')
  return (instance ? l.label : l.host) || t('envs.common.title')
})

ws.settingsPage = at.value
ws.settings = 'environments'
onBeforeUnmount(() => { ws.settings = null })
watch(at, (page) => { if (ws.settingsPage !== page) ws.settingsPage = page })
watch(() => ws.settingsPage, (page) => {
  if (ws.settings !== 'environments' || (page || null) === at.value) return
  // A machine's own address, or one of a server that is gone, is only the way to where it leads: back does not stop there.
  const here = envs.host(at.value?.split('/')[0] ?? '')
  const replace = !!at.value && (!here || (!at.value.includes('/') && !!singleOf(here)))
  void navigateTo(page ? `/environments/${page.split('/').map(encodeURIComponent).join('/')}` : '/environments', { replace })
})

/* An installer or a sign-in ends with the page that shows it: the browser asks first. */
const warn = (e: BeforeUnloadEvent) => { if (jobs.working.length) e.preventDefault() }
onMounted(() => window.addEventListener('beforeunload', warn))
onBeforeUnmount(() => window.removeEventListener('beforeunload', warn))
</script>

<template>
  <AdminOnly>
    <SettingsEnvironments v-if="read || envs.hosts.length" active />
    <SettingsSection v-else :title="t('envs.common.title')" :description="t('envs.home.description')"><PageState :error="error" :busy="loading" @retry="load" /></SettingsSection>
  </AdminOnly>
</template>
