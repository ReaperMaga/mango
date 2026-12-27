<script setup lang="ts">
import { Download, Ellipsis, RotateCw, Square, Trash2 } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import { useWorkspace } from '~/stores/workspace'
import { api } from '@/api/http'
import type { LoreStatus } from '@/api/types'
import { useSession } from '@/stores/session'
import { sizeText } from '@/utils/words'

/**
 * The Lore server. While it runs, what is in it comes first and the server itself is a tab away; when it doesn't, how it
 * stands leads, with everything that changes it.
 */
const { t } = useI18n()
useTitle(() => t('dashboard.nav.lore'))
const session = useSession()
const ws = useWorkspace()
const route = useRoute()

const { data: lore, error: readError, loading, load } = useRead(() => api<LoreStatus>('GET', '/api/lore'))
const { busy, error, run } = useDo()

/** It does not start, says why, and is tried again by itself: that can go on for long, so everything can be changed meanwhile. */
const trying = computed(() => lore.value?.state === 'starting' && !!lore.value.problem)
const moving = computed(() => lore.value?.state === 'installing' || (lore.value?.state === 'starting' && !trying.value))
let timer: ReturnType<typeof setTimeout> | undefined
let over = false
/** Work goes on in the server: it is asked often while something moves, now and then otherwise. */
function follow() {
  clearTimeout(timer)
  if (over) return
  timer = setTimeout(async () => {
    if (!document.hidden && !session.down && !busy.value) await load()
    follow()
  }, moving.value || trying.value ? 1000 : 8000)
}
onMounted(follow)
watch([moving, trying], follow)
onBeforeUnmount(() => { over = true; clearTimeout(timer) })

/** It runs, or will in a moment: the tabs stay through a restart. */
const open = computed(() => lore.value?.state === 'running' || (lore.value?.state === 'starting' && !trying.value))
const tab = computed(() => (route.query.view === 'server' ? 'server' : 'repos'))
const tabs = computed(() => [
  { key: 'repos', label: t('dashboard.repos.list'), to: '/lore' },
  { key: 'server', label: t('dashboard.repos.server'), to: '/lore?view=server' },
])

type Action = 'install' | 'update' | 'start' | 'stop' | 'restart'
const act = (what: Action) => run(what, async () => { lore.value = await api<LoreStatus>('POST', `/api/lore/${what}`) })
const ask = (what: 'stop' | 'restart' | 'update') => {
  const version = lore.value?.latest ?? ''
  ws.confirm = {
    title: t(`dashboard.lore.${what}Title`, { version }),
    body: t(`dashboard.lore.${what}Body`),
    label: t(`dashboard.lore.${what}`, { version }),
    danger: what === 'stop',
    run: () => void act(what),
  }
}

/** Nothing of it is there: never installed, or the installation failed. */
const absent = computed(() => !!lore.value && !lore.value.version)
const newer = computed(() => !!lore.value?.version && lore.value.version !== lore.value.latest)
const menu = computed<MenuItem[]>(() => {
  const l = lore.value
  const off = !!busy.value || moving.value
  return [
    { label: t('dashboard.lore.restart'), icon: RotateCw, disabled: off || l?.state !== 'running', onSelect: () => ask('restart') },
    { label: t('dashboard.lore.stop'), icon: Square, disabled: off || (l?.state !== 'running' && !trying.value), onSelect: () => ask('stop') },
    ...(newer.value ? [{ label: t('dashboard.lore.update', { version: l!.latest }), icon: Download, disabled: off, onSelect: () => ask('update') }] : []),
    { label: t('dashboard.lore.remove'), icon: Trash2, danger: true, divider: true, disabled: off, onSelect: () => { removing.value = true } },
  ]
})

const removing = ref(false)
const portOpen = ref(false)
const share = computed(() => {
  const p = lore.value?.progress
  return p && p.total > 0 ? Math.min(1, p.done / p.total) : null
})
</script>

<template>
  <SettingsSection :title="t('dashboard.nav.lore')" :description="t('dashboard.lore.text')">
    <template v-if="lore && session.admin && !absent" #actions>
      <UiButton v-if="lore.state === 'stopped'" variant="primary" :loading="busy === 'start'" :disabled="!!busy" @click="act('start')">{{ t('dashboard.lore.start') }}</UiButton>
      <UiMenu :items="menu" placement="bottom-end" :width="240" :label="t('dashboard.lore.more')">
        <template #default="{ toggle, open: shown }">
          <UiIconButton :label="t('dashboard.lore.more')" :active="shown" aria-haspopup="menu" :aria-expanded="shown" @click="toggle"><Ellipsis /></UiIconButton>
        </template>
      </UiMenu>
    </template>

    <PageState v-if="!lore" :error="readError" :busy="loading" @retry="load" />
    <template v-else>
      <LoreTabs v-if="open" :label="t('dashboard.nav.lore')" :tabs="tabs" :now="tab" />

      <!-- what is next, or what is going on -->
      <div v-if="lore.state === 'installing'" class="m-strip" role="status">
        <span class="m-grow">
          {{ absent ? t('dashboard.lore.installing') : t('dashboard.lore.updating') }}
          <span class="lo__s">{{ [lore.progress?.step, lore.progress && share !== null && lore.progress.total > 1000 ? `${sizeText(lore.progress.done)} / ${sizeText(lore.progress.total)}` : ''].filter(Boolean).join(' · ') || t('dashboard.lore.keepOpen') }}</span>
          <progress class="lo__p" :value="share ?? undefined" max="1" :aria-label="t('dashboard.lore.states.installing')" />
        </span>
      </div>
      <div v-else-if="lore.state === 'failed'" class="m-strip" role="alert">
        <span class="m-grow">
          {{ absent ? t('dashboard.lore.failedInstall') : t('dashboard.lore.failed') }}
          <span class="lo__s selectable">{{ session.admin ? lore.problem : t('dashboard.lore.failedMember') }}</span>
        </span>
        <UiButton v-if="session.admin" variant="primary" :loading="!!busy" @click="act(absent ? 'install' : 'start')">{{ t('dashboard.lore.retry') }}</UiButton>
      </div>
      <div v-else-if="trying" class="m-strip" role="status">
        <span class="m-grow">
          {{ t('dashboard.lore.trying') }}
          <span class="lo__s selectable">{{ session.admin ? lore.problem : t('dashboard.lore.failedMember') }}</span>
        </span>
      </div>
      <div v-else-if="lore.state === 'stopped'" class="m-strip" role="status">
        <span class="m-grow">{{ t('dashboard.repos.stopped') }}</span>
      </div>
      <div v-else-if="lore.state === 'absent'" class="m-strip">
        <span class="m-grow">{{ session.admin ? t('dashboard.lore.absentAdmin', { version: lore.latest, port: lore.port }) : t('dashboard.lore.absentMember') }}</span>
        <UiButton v-if="session.admin" variant="primary" :loading="busy === 'install'" @click="act('install')">{{ t('dashboard.lore.install') }}</UiButton>
      </div>
      <FormError class="lo__e" :text="error" />

      <template v-if="open && tab === 'repos'">
        <LoreHome v-if="lore.state === 'running'" :url="lore.url ?? ''" @off="load" />
        <p v-else class="lo__wait" role="status">{{ t('dashboard.repos.starting') }}</p>
      </template>
      <LoreServerGroups v-else :lore="lore" :busy="!!busy || moving" :newer="newer" @update="ask('update')" @port="portOpen = true" />
    </template>

    <template v-if="lore && session.admin">
      <LorePortDialog :open="portOpen" :lore="lore" @close="portOpen = false" @done="lore = $event" />
      <LoreRemoveDialog :open="removing" @close="removing = false" @done="lore = $event" />
    </template>
  </SettingsSection>
</template>

<style scoped>
.lo__s { display: block; color: var(--fg-subtle); overflow-wrap: anywhere; }
.lo__e, .lo__wait { padding: 8px 24px; }
.lo__wait { margin: 0; color: var(--fg-muted); }
.lo__p { display: block; width: 100%; height: 4px; margin: 8px 0 0; appearance: none; border: 0; border-radius: var(--radius-pill); background: var(--bg-active); overflow: hidden; }
.lo__p::-webkit-progress-bar { background: var(--bg-active); }
.lo__p::-webkit-progress-value { background: var(--accent); }
.lo__p::-moz-progress-bar { background: var(--accent); }
@media (max-width: 720px) { .lo__e, .lo__wait { padding: 8px 16px; } }
</style>
