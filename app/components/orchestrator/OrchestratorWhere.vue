<script setup lang="ts">
import { Check, CircleAlert, Laptop, Server } from 'lucide-vue-next'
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
 * things stop a start. Chosen in the draft, changeable while paused.
 */
const props = defineProps<{ run: Orchestration }>()

const orch = useOrchestrator()
const envs = useEnvironments()
const { t } = useI18n()
const id = useId()

const where = computed(() => (props.run.settings.where === 'environment' ? 'environment' : 'here'))
const loc = computed(() => parseEnvPath(props.run.projectPath))
const inEnv = computed(() => where.value === 'environment')
const editable = computed(() => props.run.status === 'draft' || props.run.status === 'paused' || props.run.status === 'failed')

/** What the environment has, as last checked (null while it is being looked at). */
const info = computed(() => orch.coordinatorState(props.run.projectPath))
const check = computed<CoordinatorCheck | null>(() => (info.value.state === 'ready' ? info.value.check ?? null : null))
watch(inEnv, (on) => { if (on) void orch.checkCoordinator(props.run.projectPath) }, { immediate: true })
const checks = computed<WhereCheck[]>(() => whereChecks(props.run, check.value))

const OPTIONS = [
  { value: 'here', icon: Laptop },
  { value: 'environment', icon: Server },
] as const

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
  if (c.id === 'mode') return { label: t('orchestrator.where.check.toAuto'), run: () => orch.update(props.run.id, { settings: { mode: 'auto' } }) }
  if (!l) return null
  if (c.id === 'gh' && c.gh === 'signed-out') return { label: t('orchestrator.where.check.signIn'), run: () => envs.openInstance(l.hostId, l.instance, 'login-gh') }
  return { label: t('orchestrator.where.check.components'), run: () => envs.openInstance(l.hostId, l.instance) }
}
</script>

<template>
  <div class="where">
    <span :id="`${id}-label`" class="where__label">{{ t('orchestrator.where.label') }}</span>
    <div class="where__options" role="radiogroup" :aria-labelledby="`${id}-label`">
      <label v-for="o in OPTIONS" :key="o.value" class="where__opt" :class="{ 'is-on': where === o.value, 'is-disabled': !editable }">
        <input
          class="where__input"
          type="radio"
          :name="`${id}-where`"
          :value="o.value"
          :checked="where === o.value"
          :disabled="!editable"
          @change="choose(o.value)"
        >
        <component :is="o.icon" class="where__icon" aria-hidden="true" />
        <span class="where__text">
          <span class="where__name">{{ t(`orchestrator.where.${o.value}`) }}</span>
          <span class="where__hint">{{ t(`orchestrator.where.${o.value}Hint`) }}</span>
        </span>
        <Check v-if="where === o.value" class="where__check" aria-hidden="true" />
      </label>
    </div>

    <ul v-if="inEnv" class="where__checks" role="list" :aria-label="t('orchestrator.where.needs')">
      <li v-if="info.state === 'error'" class="where__check-line is-bad">
        <CircleAlert class="where__mark" aria-hidden="true" /><span>{{ info.detail ?? t('orchestrator.where.unreachable') }}
          <button type="button" class="where__link" @click="orch.checkCoordinator(run.projectPath)">{{ t('common.actions.retry') }}</button></span>
      </li>
      <li v-else-if="!check" class="where__check-line is-quiet">{{ t('orchestrator.where.checking') }}</li>
      <li v-for="(c, i) in checks" :key="`${c.id}-${i}`" class="where__check-line" :class="{ 'is-bad': !c.ok }">
        <component :is="c.ok ? Check : CircleAlert" class="where__mark" aria-hidden="true" />
        <span>
          {{ lineOf(c) }}
          <button v-if="actionOf(c)" type="button" class="where__link" @click="actionOf(c)!.run()">{{ actionOf(c)!.label }}</button>
        </span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.where { display: grid; gap: 6px; padding-top: var(--space-3); border-top: 1px solid var(--line-soft); }
.where__label { font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
/* The two ways, as the modes are listed: a row each, the chosen one on the active wash with an accent check. */
.where__options { display: grid; gap: 1px; }
.where__opt {
  position: relative;
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) 14px;
  align-items: start;
  gap: var(--space-2);
  padding: 5px var(--space-2);
  border-radius: var(--radius-sm);
  color: var(--fg-muted);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.where__opt:hover:not(.is-disabled) { background: var(--bg-hover); color: var(--fg); }
.where__opt.is-on { background: var(--bg-active); color: var(--fg); }
.where__opt.is-disabled { cursor: default; opacity: 0.7; }
.where__input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: inherit; }
.where__opt:has(.where__input:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.where__icon { width: 14px; height: 14px; margin-top: 2px; stroke-width: 1.75; color: var(--fg-subtle); }
.where__opt.is-on .where__icon { color: var(--fg); }
.where__text { display: grid; gap: 1px; min-width: 0; }
.where__name { font-size: var(--text-sm); }
.where__opt.is-on .where__name { font-weight: 540; }
.where__hint { font-size: var(--text-xs); color: var(--fg-subtle); }
.where__check { width: 14px; height: 14px; margin-top: 2px; stroke-width: 2; color: var(--accent-ink); }

/* What the environment has: quiet lines, a check when fine, the waiting mark and a way to fix it when not. */
.where__checks { list-style: none; margin: 2px 0 0; padding: 0 0 0 var(--space-2); display: grid; gap: 3px; }
.where__check-line { display: flex; gap: 6px; font-size: var(--text-xs); color: var(--fg-subtle); }
.where__check-line.is-bad { color: var(--fg-muted); }
.where__check-line.is-quiet { color: var(--fg-faint); }
.where__mark { width: 13px; height: 13px; flex: none; margin-top: 2px; color: var(--ripe-done); }
.where__check-line.is-bad .where__mark { color: var(--ripe-waiting); }
.where__link { margin-left: 4px; padding: 0; font-size: inherit; color: var(--accent-ink); }
.where__link:hover { text-decoration: underline; }
.where__link:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; border-radius: var(--radius-xs); }
</style>
