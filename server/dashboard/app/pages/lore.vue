<script setup lang="ts">
import { Download, Ellipsis, RotateCw, Square, Trash2 } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { useWorkspace } from '~/stores/workspace'
import { fullDateTime } from '~/utils/time'
import { api } from '@/api/http'
import type { LoreStatus } from '@/api/types'
import { useSession } from '@/stores/session'
import { LORE_TONE } from '@/utils/lore'
import { sizeText } from '@/utils/words'

/** The Lore server: how it stands, how people use it, and for admins everything that changes it. */
const { t } = useI18n()
useTitle(() => t('dashboard.nav.lore'))
const session = useSession()
const ws = useWorkspace()

const { data: lore, error: readError, loading, load } = useRead(() => api<LoreStatus>('GET', '/api/lore'))
const { busy, error, run } = useDo()

/** It does not start, says why, and is tried again by itself: that can go on for long, so everything can be changed meanwhile. */
const trying = computed(() => lore.value?.state === 'starting' && !!lore.value.problem)
const moving = computed(() => lore.value?.state === 'installing' || (lore.value?.state === 'starting' && !trying.value))
let timer: ReturnType<typeof setTimeout> | undefined
/** Work goes on in the server: it is asked often while something moves, now and then otherwise. */
function follow() {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    if (!document.hidden && !session.down && !busy.value) await load()
    follow()
  }, moving.value || trying.value ? 1000 : 8000)
}
onMounted(follow)
watch([moving, trying], follow)
onBeforeUnmount(() => clearTimeout(timer))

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

/* ---------- log ---------- */
const lines = ref<string[] | null>(null)
const logError = ref<string | null>(null)
const logOpen = ref(false)
const logBox = ref<HTMLElement | null>(null)
async function readLog() {
  try {
    const box = logBox.value
    const end = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 24
    lines.value = (await api<{ lines: string[] }>('GET', '/api/lore/log')).lines
    logError.value = null
    await nextTick()
    if (end) logBox.value?.scrollTo({ top: logBox.value.scrollHeight })
  } catch (e) {
    logError.value = reasonOf(e)
  }
}
watch(logOpen, (o) => { if (o) void readLog() })
watch(lore, () => { if (logOpen.value) void readLog() })

const login = computed(() => (lore.value?.url ? `lore login ${lore.value.url}` : ''))
const clone = computed(() => (lore.value?.url ? `lore clone ${lore.value.url}/repository folder` : ''))
</script>

<script lang="ts">
import { reason as reasonOf } from '@/api/errors'
</script>

<template>
  <SettingsSection :title="t('dashboard.nav.lore')" :description="t('dashboard.lore.text')">
    <template v-if="lore && session.admin && !absent" #actions>
      <UiButton v-if="lore.state === 'stopped'" variant="primary" :loading="busy === 'start'" :disabled="!!busy" @click="act('start')">{{ t('dashboard.lore.start') }}</UiButton>
      <UiMenu :items="menu" placement="bottom-end" :width="240" :label="t('dashboard.lore.more')">
        <template #default="{ toggle, open }">
          <UiIconButton :label="t('dashboard.lore.more')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Ellipsis /></UiIconButton>
        </template>
      </UiMenu>
    </template>

    <PageState v-if="!lore" :error="readError" :busy="loading" @retry="load" />
    <template v-else>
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
      <div v-else-if="lore.state === 'absent'" class="m-strip">
        <span class="m-grow">{{ session.admin ? t('dashboard.lore.absentAdmin', { version: lore.latest, port: lore.port }) : t('dashboard.lore.absentMember') }}</span>
        <UiButton v-if="session.admin" variant="primary" :loading="busy === 'install'" @click="act('install')">{{ t('dashboard.lore.install') }}</UiButton>
      </div>
      <FormError class="lo__e" :text="error" />

      <SettingsGroup v-if="!absent || session.admin">
        <EnvFact v-if="!absent" :label="t('dashboard.lore.state')" :value="lore.state === 'running' && lore.startedAt ? t('dashboard.lore.since', { when: fullDateTime(lore.startedAt) }) : ''">
          <template #end><UiStatus :tone="LORE_TONE[lore.state]">{{ t(`dashboard.lore.states.${lore.state}`) }}</UiStatus></template>
        </EnvFact>
        <EnvFact v-if="lore.url && !absent" :label="t('dashboard.lore.address')" :value="lore.url">
          <template #end><CopyButton :value="lore.url" :what="lore.url" /></template>
        </EnvFact>
        <EnvFact v-if="session.admin" :label="t('dashboard.lore.port')" :value="`${lore.port}`">
          <template #end><UiButton variant="ghost" size="sm" :disabled="!!busy || moving" @click="portOpen = true">{{ t('dashboard.lore.change') }}</UiButton></template>
        </EnvFact>
        <template v-if="session.admin && !absent">
          <EnvFact :label="t('dashboard.lore.version')" :value="newer ? lore.version : t('dashboard.lore.newest', { version: lore.version })">
            <template v-if="newer" #end><UiButton variant="ghost" size="sm" :disabled="!!busy || moving" @click="ask('update')">{{ t('dashboard.lore.update', { version: lore.latest }) }}</UiButton></template>
          </EnvFact>
          <EnvFact v-if="lore.storeBytes !== null" :label="t('dashboard.lore.data')" :value="sizeText(lore.storeBytes)" />
          <EnvFact :label="t('dashboard.lore.log')">
            <template #end><UiButton variant="ghost" size="sm" :aria-expanded="logOpen" aria-controls="lore-log" @click="logOpen = !logOpen">{{ logOpen ? t('dashboard.lore.logHide') : t('dashboard.lore.logShow') }}</UiButton></template>
            <template #below>
              <div id="lore-log">
                <template v-if="logOpen">
                  <FormError class="lo__e" :text="logError" />
                  <pre v-if="lines" ref="logBox" class="lo__log selectable" tabindex="0" :aria-label="t('dashboard.lore.log')">{{ lines.length ? lines.join('\n') : t('dashboard.lore.logEmpty') }}</pre>
                </template>
              </div>
            </template>
          </EnvFact>
        </template>
      </SettingsGroup>

      <SettingsGroup v-if="lore.url && !absent" :title="t('dashboard.lore.use')" :note="t('dashboard.lore.useMango')">
        <div class="m-set is-stacked"><div>{{ t('dashboard.lore.signIn') }}<p class="m-set__s">{{ t('dashboard.lore.signInHint') }}</p></div><div class="m-set__c"><CopyBox :value="login" :what="t('dashboard.lore.signIn')" /></div></div>
        <div class="m-set is-stacked"><div>{{ t('dashboard.lore.clone') }}<p class="m-set__s">{{ t('dashboard.lore.cloneHint') }}</p></div><div class="m-set__c"><CopyBox :value="clone" :what="t('dashboard.lore.clone')" /></div></div>
      </SettingsGroup>
    </template>

    <template v-if="lore && session.admin">
      <LorePortDialog :open="portOpen" :lore="lore" @close="portOpen = false" @done="lore = $event" />
      <LoreRemoveDialog :open="removing" @close="removing = false" @done="lore = $event" />
    </template>
  </SettingsSection>
</template>

<style scoped>
.lo__s { display: block; color: var(--fg-subtle); overflow-wrap: anywhere; }
.lo__e { padding: 8px 24px; }
.lo__p { display: block; width: 100%; height: 4px; margin: 8px 0 0; appearance: none; border: 0; border-radius: var(--radius-pill); background: var(--bg-active); overflow: hidden; }
.lo__p::-webkit-progress-bar { background: var(--bg-active); }
.lo__p::-webkit-progress-value { background: var(--accent); }
.lo__p::-moz-progress-bar { background: var(--accent); }
.lo__log { max-height: 320px; margin: 4px 24px 16px; padding: 11px; overflow: auto; background: var(--bg-inset); border: 1px solid var(--line); border-radius: var(--radius-sm); font-family: var(--font-mono); font-size: var(--text-code); line-height: var(--lh-sm); white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 720px) { .lo__e { padding: 8px 16px; } .lo__log { margin: 4px 16px 16px; } }
</style>
