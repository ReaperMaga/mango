<script setup lang="ts">
import { RefreshCw, Share2 } from 'lucide-vue-next'
import { instanceKey, shareDay, shareExpired, useEnvironments } from '~/stores/environments'
import type { EnvShare } from '~/types/ipc'
import { useNow } from '~/utils/time'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'

/**
 * Who an instance is shared with, on its page (a settings group): one row per share link (who it
 * is for, how it reaches the instance, when it ends), each revocable after a
 * second, explicit step. "Share…" asks the page to open the share dialog. A single machine's
 * shares are keys for its agent user, read from the machine itself.
 */
const props = defineProps<{ hostId: string; instance: string; running: boolean }>()
const emit = defineEmits<{ share: [] }>()

const { t } = useI18n()
const envs = useEnvironments()
const now = useNow()
const key = computed(() => instanceKey(props.hostId, props.instance))
/** A single machine: shared through its own SSH server; "not running" means Mango can't reach it. */
const machine = computed(() => {
  const h = envs.host(props.hostId)
  return h?.machine ? h : null
})
const shares = computed(() => envs.shares[key.value] ?? null)
const loading = computed(() => !!envs.loadingShares[key.value])
const listError = computed(() => envs.shareErrors[key.value] ?? null)

function load(force = false) {
  if (!props.running) return
  if (force || (!shares.value && !loading.value)) envs.refreshShares(props.hostId, props.instance)
}
watch(() => props.running, (r) => { if (r) load() })
onMounted(() => load())
onActivated(() => load(true))

/* ---------- revoke (two steps) ---------- */

const confirming = ref<string | null>(null)
const revokeError = ref<{ id: string; message: string } | null>(null)

async function revoke(s: EnvShare) {
  revokeError.value = null
  try {
    await envs.revokeShare(props.hostId, props.instance, s.id)
    confirming.value = null
  } catch (e) {
    revokeError.value = { id: s.id, message: (e instanceof Error ? e.message : String(e)).replace(/\.$/, '') }
  }
}

const viaWord = (s: EnvShare) => (s.via === 'public' ? (machine.value ? t('envs.common.overNetwork') : t('envs.common.overInternet')) : 'Tailscale')
const description = computed(() => (machine.value
  ? t('envs.sharing.descriptionMachine', { name: machine.value.name })
  : t('envs.sharing.description', { name: props.instance })))
const shareTitle = computed(() => (props.running ? undefined : machine.value ? t('envs.sharing.reachFirst') : t('envs.sharing.startFirst')))
const revokeTitle = computed(() => (props.running ? undefined : machine.value ? t('envs.sharing.reachToRevoke') : t('envs.sharing.startToRevoke')))
const ends = (s: EnvShare) => {
  if (!s.expiresAt) return t('envs.sharing.noEnd')
  return shareExpired(s.expiresAt, now.value) ? t('envs.sharing.expired', { day: shareDay(s.expiresAt, now.value) }) : t('envs.sharing.until', { day: shareDay(s.expiresAt, now.value) })
}
</script>

<template>
  <SettingsGroup
    :title="t('envs.common.sharing')"
    :aside="shares?.length ? String(shares.length) : undefined"
    :note="description"
  >
    <template #actions>
      <UiIconButton :label="t('envs.common.checkAgain')" size="sm" :disabled="!running || loading" @click="load(true)">
        <RefreshCw :class="{ 'is-turning': loading }" />
      </UiIconButton>
      <UiButton variant="ghost" size="sm" :disabled="!running" :title="shareTitle" @click="emit('share')">
        <Share2 />{{ t('envs.common.share') }}
      </UiButton>
    </template>

    <p v-if="!running && !shares" class="shr__block shr__quiet">{{ machine ? t('envs.sharing.reachToSee') : t('envs.sharing.startToSee') }}</p>
    <p v-else-if="listError" class="shr__block shr__error" role="alert">
      {{ t('envs.sharing.readFailed') }} <span class="selectable">{{ listError }}</span>
    </p>

    <template v-if="shares?.length">
      <SettingsItem
        v-for="s in shares"
        :key="s.id"
        :name="s.label"
        :meta="[viaWord(s), s.endpoint, ends(s), t('envs.sharing.created', { day: shareDay(s.createdAt, now) })]"
      >
        <template #meta>
          <span>{{ viaWord(s) }}</span>
          <span class="shr__mono selectable">{{ s.endpoint }}</span>
          <span class="tabular" :class="{ 'shr__expired': shareExpired(s.expiresAt, now) }">{{ ends(s) }}</span>
          <span class="tabular">{{ t('envs.sharing.created', { day: shareDay(s.createdAt, now) }) }}</span>
        </template>
        <UiButton
          variant="ghost"
          size="sm"
          :disabled="!running || confirming === s.id"
          :title="revokeTitle"
          @click="confirming = s.id; revokeError = null"
        >
          {{ shareExpired(s.expiresAt, now) ? t('envs.server.remove') : t('envs.sharing.revoke') }}
        </UiButton>
        <template v-if="confirming === s.id || revokeError?.id === s.id" #below>
          <SettingsRow
            v-if="confirming === s.id"
            class="shr__confirm"
            :label="shareExpired(s.expiresAt, now) ? t('envs.sharing.confirmExpired', { name: s.label, instance }) : t('envs.sharing.confirm', { name: s.label, instance })"
            role="group"
            :aria-label="t('envs.sharing.confirmLabel', { name: s.label })"
          >
            <UiButton variant="ghost" size="sm" :disabled="envs.revoking[s.id]" @click="confirming = null">{{ t('common.actions.cancel') }}</UiButton>
            <UiButton variant="danger" size="sm" :loading="envs.revoking[s.id]" @click="revoke(s)">
              {{ shareExpired(s.expiresAt, now) ? t('envs.server.remove') : t('envs.sharing.revokeAccess') }}
            </UiButton>
          </SettingsRow>
          <p v-if="revokeError?.id === s.id" class="shr__error" role="alert">
            {{ t('envs.sharing.revokeFailed') }} <span class="selectable">{{ revokeError.message }}.</span>
          </p>
        </template>
      </SettingsItem>
    </template>
    <div v-else-if="loading" aria-busy="true" :aria-label="t('envs.sharing.loading')">
      <div v-for="n in 2" :key="n" class="shr__bones" aria-hidden="true">
        <span class="bone bone--name" /><span class="bone bone--when" />
      </div>
    </div>
    <p v-else-if="shares" class="shr__block shr__quiet">{{ t('envs.sharing.none') }}</p>
  </SettingsGroup>
</template>

<style scoped>
.shr__block { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); text-wrap: pretty; }
.shr__quiet { color: var(--fg-subtle); }
.shr__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); text-wrap: pretty; }
.shr__mono { font-family: var(--font-mono); font-size: 11px; }
.shr__expired { color: var(--ripe-waiting-fg); }
/* The confirmation sits under its row, flush with the row's text. */
.shr__confirm { min-height: 0; padding: 0 0 var(--space-1); }
.shr__confirm :deep(.srow__label) { font-size: var(--text-sm); }

.shr__bones { display: flex; align-items: center; justify-content: space-between; min-height: 54px; padding: 0 var(--space-4); }
.bone { height: 10px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.bone--name { width: 30%; height: 12px; }
.bone--when { width: 72px; }

.is-turning { animation: shr-turn 0.8s linear infinite; }
@keyframes shr-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .is-turning { animation: none; } }
</style>
