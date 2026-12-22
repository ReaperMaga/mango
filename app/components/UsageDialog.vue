<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'
import { useUsage, useUsageUpdated } from '~/stores/usage'
import { remotePlace } from '~/composables/envProjects'
import type { AgentId } from '~/types/chat'

/**
 * Usage limits of every agent's plan: the 5-hour and weekly windows (and any per-model
 * limit) as each CLI reports them, with when each starts over. Reading spends no quota.
 */
const { t } = useI18n()
const ws = useWorkspace()
const usage = useUsage()
const updated = useUsageUpdated()

/** A remote project's agents run, and are signed in, in its environment: their plans are read there. */
const where = computed(() => remotePlace(ws.activeProjectPath)?.where ?? null)

const open = computed(() => ws.dialog === 'usage')
const close = () => { if (ws.dialog === 'usage') ws.dialog = null }

watch(open, (o) => { if (o) void usage.refreshReadable() }, { immediate: true })
const refresh = () => usage.refreshReadable(true)

function signIn(agent?: AgentId) {
  close()
  ws.openSettings('agents', agent)
}
</script>

<template>
  <UiDialog :open="open" :title="t('shell.usage.title')" @close="close">
    <UsageList @sign-in="signIn" />
    <template #note><span aria-live="polite" :title="where ? t('shell.usage.ledeIn', { where }) : t('shell.usage.lede')">{{ updated }}{{ where ? ` · ${where}` : '' }}</span></template>
    <template #footer>
      <UiButton variant="ghost" :loading="usage.loading" @click="refresh">{{ t('common.actions.refresh') }}</UiButton>
      <UiButton variant="primary" data-autofocus @click="close">{{ t('common.actions.done') }}</UiButton>
    </template>
  </UiDialog>
</template>
