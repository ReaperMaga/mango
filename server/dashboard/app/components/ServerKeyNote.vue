<script setup lang="ts">
import { useSession } from '@/stores/session'

/** The server's public key, where a machine is about to be reached with it. */
defineProps<{ /** The machine was tried and does not know it. */ refused?: boolean }>()
const { t } = useI18n()
const session = useSession()
onMounted(() => { if (!session.info) void session.loadInfo().catch(() => {}) })
</script>

<template>
  <div v-if="session.info?.sshPublicKey" class="key">
    <p>{{ t(refused ? 'dashboard.key.refused' : 'dashboard.key.text') }}</p>
    <CopyBox :value="session.info.sshPublicKey" :what="t('dashboard.key.name')" />
  </div>
</template>

<style scoped>
.key { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.key p { margin: 0; color: var(--fg-muted); text-wrap: pretty; }
</style>
