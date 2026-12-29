<script setup lang="ts">
import type { Orchestration } from '~/types/orchestration'
import { AGENTS } from '~/types/chat'
import { parseEnvPath } from '~/utils/envPath'
import { whereChecks, type CoordinatorCheck, type WhereCheck } from '~/utils/orchestratorView'
import { useOrchestrator } from '~/stores/orchestrator'
import { useEnvironments } from '~/stores/environments'

/**
 * Where a remote project's run runs: from this computer (the team works while Mango is open here) or in the
 * environment (a coordinator there keeps it going with Mango closed; Full auto, no browser tools or agent calls).
 * In the environment, what it needs there is listed under the choice, each line fine or saying what to do; the same
 * things stop it from going on. Changeable while the run rests.
 */
const props = defineProps<{ run: Orchestration }>()
const emit = defineEmits<{ auto: [] }>()
const orch = useOrchestrator()
const envs = useEnvironments()
const { t } = useI18n()

const where = computed(() => (props.run.settings.where === 'environment' ? 'environment' as const : 'here' as const))
const loc = computed(() => parseEnvPath(props.run.projectPath))
const inEnv = computed(() => where.value === 'environment')
const editable = computed(() => props.run.status === 'paused' || props.run.status === 'failed')
const options = computed(() => (['here', 'environment'] as const).map(value => ({ value, label: t(`orchestrator.where.${value}`), hint: t(`orchestrator.where.${value}Hint`) })))

/** What the environment has, as last checked (null while it is being looked at). */
const info = computed(() => orch.coordinatorState(props.run.projectPath))
const check = computed<CoordinatorCheck | null>(() => (info.value.state === 'ready' ? info.value.check ?? null : null))
watch(inEnv, (on) => { if (on) void orch.checkCoordinator(props.run.projectPath) }, { immediate: true })
const checks = computed<WhereCheck[]>(() => whereChecks(props.run, check.value))
function choose(v: 'here' | 'environment') {
  if (v !== where.value) orch.update(props.run.id, { settings: { where: v } })
}

const cliName = (cli: 'claude' | 'codex' | 'opencode') => AGENTS[cli].name
function lineOf(c: WhereCheck): string {
  switch (c.id) {
    case 'node': return c.ok ? t('orchestrator.where.check.nodeOk', { version: c.version ?? '' }) : c.version ? t('orchestrator.where.check.nodeOld', { version: c.version }) : t('orchestrator.where.check.nodeMissing')
    case 'cli': return c.ok ? t('orchestrator.where.check.cliOk', { agent: cliName(c.cli) }) : t('orchestrator.where.check.cliMissing', { agent: cliName(c.cli) })
    case 'gh': return c.ok ? t('orchestrator.where.check.ghOk') : c.gh === 'signed-out' ? t('orchestrator.where.check.ghSignedOut') : t('orchestrator.where.check.ghMissing')
    case 'mode': return c.ok ? t('orchestrator.where.check.modeOk') : t('orchestrator.where.check.modeAsk')
  }
}
/** The way to fix a line, when there is one here. */
function actionOf(c: WhereCheck): { label: string; run: () => void } | null {
  if (c.ok) return null
  const l = loc.value
  if (c.id === 'mode') return { label: t('orchestrator.where.check.toAuto'), run: () => emit('auto') }
  if (!l) return null
  if (c.id === 'gh' && c.gh === 'signed-out') return { label: t('orchestrator.where.check.signIn'), run: () => envs.openInstance(l.hostId, l.instance, 'login-gh') }
  return { label: t('orchestrator.where.check.components'), run: () => envs.openInstance(l.hostId, l.instance) }
}
</script>

<template>
  <SettingsRow v-slot="{ labelId }" :label="t('orchestrator.where.label')" :hint="t(`orchestrator.where.${where}Hint`)" :disabled="!editable">
    <UiSelect :model-value="where" :labelledby="labelId" :label="t('orchestrator.where.label')" :options="options" :disabled="!editable" @update:model-value="choose" />
  </SettingsRow>
  <ul v-if="inEnv" class="where" role="list" :aria-label="t('orchestrator.where.needs')">
    <li v-if="info.state === 'error'"><UiRipenessDot status="error" /><span>{{ info.detail ?? t('orchestrator.where.unreachable') }}</span><UiButton variant="ghost" size="sm" @click="orch.checkCoordinator(run.projectPath)">{{ t('common.actions.retry') }}</UiButton></li>
    <li v-else-if="!check" class="m-quiet"><UiRipenessDot status="running" /><span role="status">{{ t('orchestrator.where.checking') }}</span></li>
    <li v-for="(c, i) in checks" :key="`${c.id}-${i}`"><UiRipenessDot :status="c.ok ? 'done' : 'error'" /><span :class="{ 'is-fail': !c.ok }">{{ lineOf(c) }}</span><UiButton v-if="actionOf(c)" variant="ghost" size="sm" @click="actionOf(c)!.run()">{{ actionOf(c)!.label }}</UiButton></li>
  </ul>
</template>

<style scoped>
.where { margin: 0 0 12px; padding: 0 24px; list-style: none; }
.where li { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; gap: 8px; align-items: center; min-height: var(--h-row); color: var(--fg-muted); }
.where li :deep(.btn) { margin-right: -8px; }
</style>
