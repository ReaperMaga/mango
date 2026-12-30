<script setup lang="ts">
import { Boxes, SquareKanban } from 'lucide-vue-next'
import { useLore } from '~/stores/lore'
import { useMangoCloud } from '~/stores/mangoCloud'
import { useWorkspace } from '~/stores/workspace'
import { read, reg } from '~/plugin-host/registry'
import { normalizeLoreServer } from '~/utils/lore'
import LoreLoginJob from './LoreLoginJob.vue'
import PluginGlyph from '../plugins/PluginGlyph.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'

/**
 * Settings > Mango Cloud, what else the server has: its Lore server (saved among this computer's Lore servers, signed
 * in to with the CLI's own flow), and what plugins do with it (`mango.server.registerService`), the Planner first.
 */
const { t } = useI18n()
const lore = useLore()
const server = useMangoCloud()
const ws = useWorkspace()

/* ---------- Lore ---------- */

const url = computed(() => (server.look?.lore?.url ? normalizeLoreServer(server.look.lore.url) : null))
const saved = computed(() => lore.servers?.find(s => s.url === url.value) ?? null)
const check = computed(() => (url.value ? lore.checkOf(url.value) : null))
const adding = ref(false)
const signingIn = ref(false)
const loreError = ref<string | null>(null)

const loreText = computed(() => {
  const l = server.look?.lore
  if (!l || l.state === 'absent' || l.state === 'installing') return t('settings.server.lore.none')
  return l.state === 'running' ? null : t('settings.server.lore.stopped')
})

onMounted(() => { if (!lore.servers) void lore.loadServers() })
watch(saved, (s) => { if (s && !lore.checkOf(s.url)) void lore.check(s.url) }, { immediate: true })

async function addLore() {
  if (!url.value || adding.value) return
  adding.value = true
  loreError.value = null
  try {
    const s = await lore.upsert({ name: `Lore, ${server.host}`, url: url.value })
    const now = s && await lore.check(s.url)
    if (now?.auth === 'signedOut') signingIn.value = true
  } catch (e) {
    loreError.value = e instanceof Error ? e.message : String(e)
  } finally {
    adding.value = false
  }
}

/* ---------- plugins ---------- */

const services = computed(() => reg.serverServices.map(s => ({
  id: s.fullId,
  title: s.title,
  icon: s.icon ?? SquareKanban,
  text: read(s.description, s.pluginId, ''),
  on: read(s.connected, s.pluginId, false),
  status: s.status === undefined ? undefined : read(s.status, s.pluginId, undefined),
  connect: () => s.connect(),
})))
const hasPlanner = computed(() => services.value.some(s => s.id === 'planner.boards'))
const connecting = ref<string | null>(null)
const errors = ref<Record<string, string | null>>({})
async function connect(s: { id: string; connect: () => unknown }) {
  if (connecting.value) return
  connecting.value = s.id
  errors.value[s.id] = null
  try {
    const why = await s.connect()
    errors.value[s.id] = typeof why === 'string' && why ? why : null
  } catch (e) {
    errors.value[s.id] = e instanceof Error ? e.message : String(e)
  } finally {
    connecting.value = null
  }
}
</script>

<template>
  <SettingsGroup :title="t('settings.server.services')">
    <SettingsItem name="Lore" :meta="[loreText]">
      <template #icon><Boxes /></template>
      <template v-if="!loreText" #meta><span class="m-mono addr selectable">{{ url }}</span></template>
      <template v-if="!loreText">
        <UiButton v-if="!saved" :loading="adding" @click="addLore">{{ t('settings.server.lore.add') }}</UiButton>
        <template v-else-if="check?.loading"><UiStatus tone="busy" role="status">{{ t('settings.server.state.looking') }}</UiStatus></template>
        <UiButton v-else-if="check?.check?.auth === 'signedOut' && !signingIn" @click="signingIn = true">{{ t('settings.server.lore.signIn') }}</UiButton>
        <UiStatus v-else-if="check?.check?.auth === 'signedIn'" tone="good" role="status">{{ check.check.user ? t('settings.server.lore.signedIn', { user: check.check.user }) : t('settings.server.lore.ready') }}</UiStatus>
        <!-- What else a check can say, and how to go on, is at its row among the Lore servers. -->
        <UiButton v-else variant="ghost" @click="ws.openVcs('lore')">{{ t('settings.server.lore.added') }}</UiButton>
      </template>
      <template v-if="loreError || (signingIn && saved)" #below>
        <p v-if="loreError" class="bad selectable" role="alert">{{ loreError }}</p>
        <LoreLoginJob v-if="signingIn && saved" :url="saved.url" :name="saved.name" @close="signingIn = false" />
      </template>
    </SettingsItem>

    <SettingsItem v-if="!hasPlanner" :name="t('settings.server.planner.name')" :meta="[t('settings.server.planner.missing')]">
      <template #icon><SquareKanban /></template>
      <UiButton @click="ws.openSettings('plugins')">{{ t('settings.server.planner.plugins') }}</UiButton>
    </SettingsItem>
    <SettingsItem v-for="s in services" :key="s.id" :name="s.title" :meta="[s.text]">
      <template #icon><PluginGlyph :icon="s.icon" /></template>
      <UiStatus v-if="s.on" :tone="s.status?.tone ?? 'good'" role="status">{{ s.status?.text ?? t('settings.server.service.connected') }}</UiStatus>
      <UiButton v-if="!s.on || s.status?.tone === 'bad'" :loading="connecting === s.id" @click="connect(s)">{{ t('settings.server.service.connect') }}</UiButton>
      <template v-if="errors[s.id]" #below><p class="bad selectable" role="alert">{{ errors[s.id] }}</p></template>
    </SettingsItem>
  </SettingsGroup>
</template>

<style scoped>
.addr { font-size: var(--text-xs); }
.bad { margin: 0; color: var(--ripe-error-fg); text-wrap: pretty; }
</style>
