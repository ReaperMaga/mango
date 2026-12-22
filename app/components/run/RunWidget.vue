<script setup lang="ts">
import { Cable, ChevronDown, RotateCw, Square, Play } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useRunConfigs } from '~/stores/run'
import { isEnvPath, parseEnvPath } from '~/utils/envPath'
import type { RunConfig } from '~/types/run'
import { commandsOf, groupDir, isCompound } from '~/utils/runConfigs'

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
    <RunMenu v-slot="{ toggle, open }" :path="path">
      <UiButton
        variant="ghost"
        size="sm"
        class="run__pick"
        aria-haspopup="menu"
        :aria-expanded="open"
        :aria-label="`${t('run.configurations')}: ${pickLabel}`"
        :title="open ? undefined : pickTitle"
        @click="toggle"
      >
        <UiRipenessDot v-if="live" status="running" />
        <span v-if="pickDir" class="m-cut m-quiet run__dir">{{ pickDir }}</span>
        <span class="m-cut">{{ pickLabel }}</span>
        <ChevronDown class="btn__chev" />
      </UiButton>
    </RunMenu>
    <UiIconButton :label="runLabel" :shortcut="ws.keyLabel('run')" @click="runSelected()"><RotateCw v-if="live" /><Play v-else /></UiIconButton>
    <UiIconButton v-if="remote" :label="proxyLabel" :active="proxied || forwards.length > 0" :disabled="!selected" @click="runSelected(true)"><Cable /></UiIconButton>
    <UiIconButton
      v-if="live"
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
.run__pick { min-width: 0; max-width: 240px; }
.run__pick > .m-cut { min-width: 0; }
.run__dir { max-width: 112px; }
@media (max-width: 1180px) {
  .run__dir { display: none; }
  .run__pick { max-width: 160px; }
}
</style>
