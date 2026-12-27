<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { fullDateTime } from '~/utils/time'
import { api } from '@/api/http'
import { reason } from '@/api/errors'
import type { LoreStatus } from '@/api/types'
import { useSession } from '@/stores/session'
import { LORE_TONE } from '@/utils/lore'
import { sizeText } from '@/utils/words'

/** The Lore server itself: its facts, for admins what changes them, and how a computer signs in. */
const props = defineProps<{ lore: LoreStatus; /** Something is being done to it. */ busy: boolean; newer: boolean }>()
defineEmits<{ update: []; port: [] }>()
const { t } = useI18n()
const session = useSession()
const absent = computed(() => !props.lore.version)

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
    logError.value = reason(e)
  }
}
watch(logOpen, (o) => { if (o) void readLog() })
watch(() => props.lore, () => { if (logOpen.value) void readLog() })
</script>

<template>
  <SettingsGroup v-if="!absent || session.admin">
    <EnvFact v-if="!absent" :label="t('dashboard.lore.state')" :value="lore.state === 'running' && lore.startedAt ? t('dashboard.lore.since', { when: fullDateTime(lore.startedAt) }) : ''">
      <template #end><UiStatus :tone="LORE_TONE[lore.state]">{{ t(`dashboard.lore.states.${lore.state}`) }}</UiStatus></template>
    </EnvFact>
    <EnvFact v-if="lore.url && !absent" :label="t('dashboard.lore.address')" :value="lore.url">
      <template #end><CopyButton :value="lore.url" :what="lore.url" /></template>
    </EnvFact>
    <EnvFact v-if="session.admin" :label="t('dashboard.lore.port')" :value="`${lore.port}`">
      <template #end><UiButton variant="ghost" size="sm" :disabled="busy" @click="$emit('port')">{{ t('dashboard.lore.change') }}</UiButton></template>
    </EnvFact>
    <template v-if="session.admin && !absent">
      <EnvFact :label="t('dashboard.lore.version')" :value="newer ? lore.version : t('dashboard.lore.newest', { version: lore.version })">
        <template v-if="newer" #end><UiButton variant="ghost" size="sm" :disabled="busy" @click="$emit('update')">{{ t('dashboard.lore.update', { version: lore.latest }) }}</UiButton></template>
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
    <LoreCommand :title="t('dashboard.lore.signIn')" :hint="t('dashboard.lore.signInHint')" :command="`lore login ${lore.url}`" />
    <LoreCommand :title="t('dashboard.lore.clone')" :hint="t('dashboard.lore.cloneHint')" :command="`lore clone ${lore.url}/repository folder`" />
  </SettingsGroup>
</template>

<style scoped>
.lo__e { padding: 8px 24px; }
.lo__log { max-height: 320px; margin: 4px 24px 16px; padding: 11px; overflow: auto; background: var(--bg-inset); border: 1px solid var(--line); border-radius: var(--radius-sm); font-family: var(--font-mono); font-size: var(--text-code); line-height: var(--lh-sm); white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 720px) { .lo__e { padding: 8px 16px; } .lo__log { margin: 4px 16px 16px; } }
</style>
