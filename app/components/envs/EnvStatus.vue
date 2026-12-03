<script setup lang="ts">
import type { EnvInstanceStatus } from '~/types/ipc'
import type { EnvBusy, HostTone } from '~/stores/environments'
import SettingsStatus from '~/components/settings/SettingsStatus.vue'

/**
 * A state in Settings > Environments, as a SettingsStatus (a dot and a word): an instance's (`status`,
 * with the action Mango has in flight winning over it), or a server's, machine's or joined environment's
 * (`state`, from `hostState` / `machineState` / `directState`).
 */
const props = withDefaults(defineProps<{
  status?: EnvInstanceStatus | null
  /** An action Mango has in flight; it wins over the reported status. */
  busy?: EnvBusy | null
  state?: { tone: HostTone; label: string } | null
}>(), { status: null, busy: null, state: null })

const { t } = useI18n()

type Tone = 'good' | 'warn' | 'bad' | 'busy' | 'idle'
const HOST: Record<HostTone, Tone> = { ready: 'good', setup: 'warn', bad: 'bad', checking: 'busy', unknown: 'idle' }

const view = computed<{ tone: Tone; label: string }>(() => {
  if (props.state) return { tone: HOST[props.state.tone], label: props.state.label }
  switch (props.busy) {
    case 'start': return { tone: 'busy', label: t('envs.status.starting') }
    case 'stop': return { tone: 'busy', label: t('envs.status.stopping') }
    case 'restart': return { tone: 'busy', label: t('envs.status.restarting') }
    case 'delete': return { tone: 'busy', label: t('envs.status.deleting') }
    case 'rename': return { tone: 'busy', label: t('envs.status.renaming') }
    case 'resize': return { tone: 'busy', label: t('envs.status.resizing') }
  }
  switch (props.status) {
    case 'running': return { tone: 'good', label: t('envs.status.running') }
    case 'starting': return { tone: 'busy', label: t('envs.status.starting') }
    case 'stopping': return { tone: 'busy', label: t('envs.status.stopping') }
    case 'stopped': return { tone: 'idle', label: t('envs.status.stopped') }
    case 'frozen': return { tone: 'idle', label: t('envs.status.frozen') }
    case 'error': return { tone: 'bad', label: t('envs.status.error') }
    default: return { tone: 'idle', label: t('envs.status.unknown') }
  }
})
</script>

<template>
  <SettingsStatus :tone="view.tone">{{ view.label }}</SettingsStatus>
</template>
