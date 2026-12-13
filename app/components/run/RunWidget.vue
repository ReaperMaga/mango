<script setup lang="ts">
import { Cable, ChevronDown, RotateCw, Square, Play } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useRunConfigs } from '~/stores/run'
import { isEnvPath, parseEnvPath } from '~/utils/envPath'
import type { RunConfig } from '~/types/run'
import { commandsOf, groupDir, isCompound } from '~/utils/runConfigs'
import { runConfigIcon } from '~/utils/runKinds'

/**
 * The run configurations of the working copy in view, top right in the titlebar like an IDE's: the
 * configuration picker (RunMenu), Run (Rerun while it runs), Run proxied in a remote project (its ports
 * forwarded to the same ports here), and Stop while it runs. The active chat's worktree is that folder,
 * so its commands run there and its files are the ones looked at.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const runs = useRunConfigs()

const path = computed(() => threads.workdir ?? ws.activeProjectPath)
const remote = computed(() => isEnvPath(path.value))
const selected = computed(() => runs.selectedFor(path.value))
const live = computed(() => (path.value && selected.value ? runs.liveRun(path.value, selected.value.id) : null))
const forwards = computed(() => runs.forwardsFor(path.value))

/* Configurations are looked for when a project comes into view, and again (when stale) as the picker opens or the window comes back. */
function look(force = false) {
  if (path.value) void runs.detect(path.value, force)
}
watch(path, () => look(), { immediate: true })
const onFocus = () => { if (path.value && !isEnvPath(path.value)) look() }
onMounted(() => window.addEventListener('focus', onFocus))
onBeforeUnmount(() => window.removeEventListener('focus', onFocus))

/** What a configuration's row says under its name: its command line, or each of them. */
const commandHint = (c: RunConfig) => (isCompound(c) ? commandsOf(c).map(x => x.command).join('  +  ') : c.command)

/** The picker's words: the chosen configuration, with its sub-project before it. */
const pickLabel = computed(() => selected.value?.name ?? t('run.addShort'))
const pickDir = computed(() => (selected.value ? groupDir(selected.value) : ''))
const pickTitle = computed(() => {
  const c = selected.value
  if (!c) return t('run.pickTitle')
  const dir = groupDir(c)
  return `${dir ? `${dir}: ` : ''}${c.name}\n${commandHint(c)}`
})

function runSelected(proxied = false) {
  const p = path.value
  const c = selected.value
  if (!p) return
  if (!c) { runs.openDialog(p, 'new'); return }
  runs.run(p, c.id, proxied)
}
/** Stop every command of the chosen configuration's run. */
function stopSelected() {
  if (path.value && selected.value) runs.stopConfig(path.value, selected.value.id)
}

const runLabel = computed(() => (live.value ? t('run.rerunNamed', { name: selected.value!.name }) : selected.value ? t('run.runNamed', { name: selected.value.name }) : t('run.run')))
/** Run proxied: where it runs, and which ports are forwarded now. */
const proxyLabel = computed(() => {
  const env = parseEnvPath(path.value)
  const base = t('run.runProxied', { place: env?.instance ?? '' })
  const ports = forwards.value.map(f => (f.local === f.port ? `${f.port}` : `${f.local} → ${f.port}`))
  return ports.length ? `${base}\n${t('run.forwardedNow', { ports: ports.join(', ') })}` : base
})
const proxied = computed(() => !!live.value?.run?.proxied)
</script>

<template>
  <div v-if="path" class="run" role="group" :aria-label="t('run.label')">
    <RunMenu :path="path">
      <template #default="{ toggle, open }">
        <button
          type="button"
          class="run__pick"
          :class="{ 'is-empty': !selected }"
          aria-haspopup="menu"
          :aria-expanded="open"
          :aria-label="`${t('run.configurations')}: ${pickLabel}`"
          :title="open ? undefined : pickTitle"
          @click="toggle"
        >
          <component :is="selected ? runConfigIcon(selected) : Play" class="run__kind" :class="{ 'is-running': !!live }" aria-hidden="true" />
          <span v-if="pickDir" class="run__dir">{{ pickDir }}</span>
          <span class="run__name">{{ pickLabel }}</span>
          <ChevronDown class="run__chev" aria-hidden="true" />
        </button>
      </template>
    </RunMenu>
    <UiIconButton class="run__go" :label="runLabel" :shortcut="ws.keyLabel('run')" @click="runSelected()">
      <RotateCw v-if="live" />
      <Play v-else />
    </UiIconButton>
    <UiIconButton
      v-if="remote"
      class="run__proxy"
      :class="{ 'has-forwards': forwards.length > 0 }"
      :label="proxyLabel"
      :active="proxied"
      :disabled="!selected"
      @click="runSelected(true)"
    >
      <Cable />
    </UiIconButton>
    <UiIconButton
      v-if="live"
      class="run__stop"
      :label="live.run?.stopping ? t('run.stopNow') : t('run.stopNamed', { name: selected?.name ?? '' })"
      :shortcut="ws.keyLabel('run-stop')"
      @click="stopSelected"
    >
      <Square />
    </UiIconButton>
  </div>
</template>

<style scoped>
.run { display: flex; align-items: center; gap: 2px; min-width: 0; }

.run__pick {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  height: 28px;
  min-width: 0;
  max-width: 260px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-md);
  font-size: var(--text-xs);
  color: var(--fg);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
/* While its menu is open it keeps the shared opened mark (base.css: aria-expanded). */
.run__pick:hover { background: var(--bg-hover); }
.run__pick.is-empty { color: var(--fg-muted); }
.run__kind { width: 14px; height: 14px; flex: none; color: var(--fg-muted); stroke-width: 1.85; }
.run__kind.is-running { color: var(--ripe-done-fg); }
.run__dir {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--fg-subtle);
}
.run__dir::after { content: '/'; margin-left: var(--space-1); color: var(--fg-faint); }
.run__name { min-width: 0; font-weight: 520; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.run__chev { width: 14px; height: 14px; color: var(--fg-subtle); flex: none; }

/* Run and Stop carry their meaning in colour, as in an IDE; quiet until hovered otherwise. */
.run__go :deep(svg) { color: var(--ripe-done-fg); }
.run__stop :deep(svg) { color: var(--ripe-error-fg); }
.run__proxy.has-forwards :deep(svg) { color: var(--accent-ink); }

@media (max-width: 1180px) {
  .run__dir { display: none; }
  .run__pick { max-width: 180px; }
}
@media (max-width: 1000px) {
  .run__pick { max-width: 130px; }
}
</style>
