<script setup lang="ts">
import { type EnvAt, placeOf } from '~/composables/envActions'
import { shareDay, shareExpired, useEnvironments } from '~/stores/environments'
import { useWorkspace } from '~/stores/workspace'
import type { EnvShare } from '~/types/ipc'
import { useNow } from '~/utils/time'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import EnvFact from './EnvFact.vue'

/**
 * Who an environment is shared with: one row per link (who it is for, how they reach it, until when), each taken back
 * after a question. A single machine's shares are keys for its agent user, read from the machine itself.
 */
const props = defineProps<{ at: EnvAt; running: boolean }>()
const emit = defineEmits<{ share: [] }>()

const { t } = useI18n()
const envs = useEnvironments()
const now = useNow()
const key = computed(() => placeOf(props.at))
const machine = computed(() => !!envs.host(props.at.hostId)?.machine)
const shares = computed(() => envs.shares[key.value] ?? null)
const loading = computed(() => !!envs.loadingShares[key.value])
const listError = computed(() => envs.shareErrors[key.value] ?? null)

function load(force = false) {
  if (props.running && (force || (!shares.value && !loading.value))) void envs.refreshShares(props.at.hostId, props.at.instance)
}
watch(() => props.running, () => load())
onMounted(() => load())
onActivated(() => load(true))

const revokeError = ref<string | null>(null)
function askRevoke(s: EnvShare) {
  const over = shareExpired(s.expiresAt, now.value)
  useWorkspace().confirm = {
    title: t(over ? 'envs.sharing.removeTitle' : 'envs.sharing.revokeTitle', { name: s.label }),
    body: t(over ? 'envs.sharing.removeBody' : 'envs.sharing.revokeBody', { instance: props.at.instance }),
    label: over ? t('envs.server.remove') : t('envs.sharing.revoke'),
    danger: true,
    run: async () => {
      revokeError.value = null
      try {
        await envs.revokeShare(props.at.hostId, props.at.instance, s.id)
      } catch (e) {
        revokeError.value = e instanceof Error ? e.message : String(e)
      }
    },
  }
}

const how = (s: EnvShare) => {
  const via = s.via === 'public' ? (machine.value ? t('envs.common.overNetwork') : t('envs.common.overInternet')) : t('envs.sharing.tailnet')
  const day = s.expiresAt ? shareDay(s.expiresAt, now.value) : ''
  if (!s.expiresAt) return via
  return shareExpired(s.expiresAt, now.value) ? t('envs.sharing.ended', { via, day }) : t('envs.sharing.untilDay', { via, day })
}
</script>

<template>
  <SettingsGroup :title="t('envs.kit.people')">
    <template #actions>
      <UiButton variant="ghost" size="sm" :disabled="!running" @click="emit('share')">{{ t('envs.common.share') }}</UiButton>
    </template>
    <EnvFact v-for="s in shares ?? []" :key="s.id" :label="s.label" :value="how(s)">
      <span :title="`${s.endpoint}\n${t('envs.sharing.created', { day: shareDay(s.createdAt, now) })}`" :class="{ 'is-wait': shareExpired(s.expiresAt, now) }">{{ how(s) }}</span>
      <template #end>
        <UiButton variant="ghost" size="sm" :disabled="!running" :loading="!!envs.revoking[s.id]" @click="askRevoke(s)">
          {{ shareExpired(s.expiresAt, now) ? t('envs.server.remove') : t('envs.sharing.revoke') }}
        </UiButton>
      </template>
    </EnvFact>
    <EnvFact v-if="!shares?.length" :label="t('envs.tool.onlyYou')" :value="shares || !running ? '' : listError ? t('envs.sharing.readFailed') : t('envs.state.checking')" />
    <p v-if="listError || revokeError" class="people__bad selectable" role="alert">{{ revokeError ?? listError }}</p>
  </SettingsGroup>
</template>

<style scoped>
.is-wait { color: var(--ripe-waiting-fg); }
.people__bad { margin: 0; padding: 4px 24px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--ripe-error-fg); }
</style>
