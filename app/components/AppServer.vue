<script setup lang="ts">
import { Cloud, CloudAlert, CloudCheck, CloudOff, LayoutDashboard, RefreshCw, RotateCw } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { openExternal } from '~/composables/useBackend'
import { useMangoServer } from '~/stores/mangoServer'
import { useWorkspace } from '~/stores/workspace'

/**
 * The title bar's cloud: whether this computer is connected to a Mango Server, and the way there. Without one, or while
 * a sign-in waits for the browser, it opens Settings > Mango Server at once; connected, it opens a short menu.
 * It only shows what `useServerSync` found: it never asks the server by itself.
 */
const { t } = useI18n()
const server = useMangoServer()
const ws = useWorkspace()

type State = 'none' | 'waiting' | 'looking' | 'ok' | 'offline' | 'signedOut'
const state = computed<State>(() => {
  if (server.asked) return 'waiting'
  if (!server.account) return 'none'
  return server.look?.state ?? 'looking'
})
const ICONS = { none: Cloud, waiting: Cloud, looking: Cloud, ok: CloudCheck, offline: CloudOff, signedOut: CloudAlert }

const word = computed(() => {
  if (state.value === 'none') return t('shell.titlebar.serverNone')
  if (state.value === 'waiting') return t('settings.server.wait.title')
  return t(`settings.server.state.${state.value}`)
})
const label = computed(() => `${server.host || t('settings.nav.server')}: ${word.value}`)

const settings = () => ws.openSettings('server')
const items = computed<MenuItem[]>(() => {
  const a = server.account
  if (!a) return []
  return [
    { label: server.host, hint: `${word.value} · @${a.me.handle}`, icon: ICONS[state.value], onSelect: settings },
    state.value === 'signedOut'
      // The code to compare is on the page.
      ? { label: t('settings.server.connectAgain'), icon: RotateCw, divider: true, disabled: server.connecting, onSelect: () => { settings(); void server.connect(a.url) } }
      : { label: t('settings.server.dashboard'), icon: LayoutDashboard, divider: true, onSelect: () => void openExternal(a.url) },
    { label: t('settings.server.check'), icon: RefreshCw, disabled: server.looking, keepOpen: true, onSelect: () => void server.refresh() },
  ]
})
</script>

<template>
  <UiMenu v-if="server.account && !server.asked" :items="items" :width="264" placement="bottom-end" :label="t('settings.nav.server')">
    <template #default="{ toggle, open }">
      <UiIconButton :label="label" aria-haspopup="menu" :aria-expanded="open" @click="toggle()">
        <component :is="ICONS[state]" :class="{ 'is-wait': state === 'signedOut' }" />
      </UiIconButton>
    </template>
  </UiMenu>
  <UiIconButton v-else-if="server.loaded" :label="label" @click="settings()"><component :is="ICONS[state]" /></UiIconButton>
</template>
