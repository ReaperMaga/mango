<script setup lang="ts">
import { ChevronsUpDown, House, LogOut, MonitorSmartphone, Package, PackageOpen, Server, Settings, SquareKanban, UserRound, Users } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { useWorkspace } from '~/stores/workspace'
import { useAssets } from '@/stores/assets'
import { useSession } from '@/stores/session'
import { reason } from '@/api/errors'
import { cap } from '@/utils/account'

/** Where to go, and who is signed in. Members see only the pages that have something for them. */
const { t } = useI18n()
const session = useSession()
const assets = useAssets()
const ws = useWorkspace()
const route = useRoute()

const pages = computed(() => [
  { to: '/', icon: House, label: t('dashboard.nav.overview') },
  { to: '/environments', icon: Server, label: t('envs.common.title') },
  { to: '/lore', icon: Package, label: t('dashboard.nav.lore') },
  { to: '/assets', icon: PackageOpen, label: t('dashboard.nav.assets'), percent: assets.percent },
  { to: '/planner', icon: SquareKanban, label: t('dashboard.nav.planner') },
  ...(session.admin ? [{ to: '/people', icon: Users, label: t('dashboard.nav.people') }] : []),
  { to: '/devices', icon: MonitorSmartphone, label: t('dashboard.nav.devices') },
  { to: '/settings', icon: Settings, label: t('dashboard.nav.settings') },
])
const here = (to: string) => (to === '/' ? route.path === '/' : route.path === to || route.path.startsWith(`${to}/`))

/** Files on their way end with the sign-in: asked first. */
function askSignOut() {
  if (!assets.busy) return void signOut()
  ws.confirm = {
    title: t('dashboard.assets.signOutTitle'),
    body: assets.uploading ? t('dashboard.assets.signOutUploads') : t('dashboard.assets.signOutDownload'),
    label: t('dashboard.nav.signOut'),
    danger: true,
    run: () => void signOut(),
  }
}
async function signOut() {
  try {
    await session.signOut()
    await navigateTo('/login')
  } catch (e) {
    ws.confirm = { title: t('dashboard.nav.signOutFailed'), body: reason(e), label: t('common.actions.close'), info: true, run: () => {} }
  }
}
const items = computed<MenuItem[]>(() => [
  { label: t('dashboard.settings.account'), icon: UserRound, onSelect: () => void navigateTo('/settings') },
  { label: t('dashboard.nav.signOut'), icon: LogOut, divider: true, onSelect: askSignOut },
])
</script>

<template>
  <div class="sn">
    <NuxtLink to="/" class="sn__top" :aria-label="t('dashboard.title')">
      <UiMangoMark :size="20" aria-hidden="true" />
      <span class="sn__t">
        <span class="m-cut m-name">{{ t('dashboard.title') }}</span>
        <span class="m-cut m-small m-quiet">{{ session.host }}</span>
      </span>
    </NuxtLink>
    <nav class="sn__nav" :aria-label="t('dashboard.nav.label')">
      <NuxtLink v-for="p in pages" :key="p.to" :to="p.to" class="m-row" :class="{ 'm-row--end0': p.percent == null }" active-class="" exact-active-class="" :aria-current="here(p.to) ? 'page' : undefined">
        <component :is="p.icon" aria-hidden="true" />
        <span class="m-cut">{{ p.label }}</span>
        <span v-if="p.percent != null" class="m-row__e tabular" :aria-label="t('dashboard.assets.uploaded', { n: p.percent })">{{ p.percent }} %</span>
      </NuxtLink>
    </nav>
    <UiMenu v-if="session.me" class="sn__me" :items="items" placement="top-start" :width="220" :label="t('dashboard.nav.account')">
      <template #default="{ toggle, open }">
        <button type="button" class="m-row is-two sn__who" :aria-label="`${t('dashboard.nav.account')}: ${session.me.name}`" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
          <UserRound aria-hidden="true" />
          <span class="m-row__m">
            <span class="m-row__t"><span class="m-cut">{{ session.me.name }}</span></span>
            <span class="m-row__s">{{ t(`dashboard.roles.${session.me.role}`) }}</span>
          </span>
          <span class="m-row__e"><ChevronsUpDown aria-hidden="true" /></span>
        </button>
      </template>
    </UiMenu>
  </div>
</template>

<style scoped>
.sn { display: flex; flex-direction: column; height: 100%; min-height: 0; padding: 8px; }
.sn__top { display: grid; grid-template-columns: 20px minmax(0, 1fr); column-gap: 8px; align-items: center; padding: 8px 8px 16px 6px; color: var(--fg); text-decoration: none; border-radius: var(--radius-sm); }
.sn__t { display: grid; }
.sn__nav { flex: 1; min-height: 0; display: grid; gap: 2px; align-content: start; overflow-y: auto; }
.sn__nav .m-row { min-height: var(--h-ctl); }
.sn__me { display: block; }
.sn__who { width: 100%; text-align: left; }
</style>
